import fs from "fs";
import os from "os";
import path from "path";
import zlib from "zlib";
import { Prisma, type PrismaClient } from "@prisma/client";
import pkg from "../../../package.json";

/**
 * The portable backup - download the whole database as one file, and import it
 * into any install of the app, including a newer version. Added 2026-11-21 for
 * the move to the packaged desktop app.
 *
 * Their words: "in the setting give a option to download the db backup and
 * import, so I can donwload it and import it into new version of the app."
 *
 * WHY NOT pg_dump. The nightly `db:backup` dump is still the disaster-recovery
 * copy, but it needs the Postgres tools beside it, and a pg_dump restores the
 * OLD schema exactly - a newer app with a changed table cannot load it. This
 * format is the app's own: every row of every model, written by Prisma and read
 * back through the schema of whichever version is importing it. A field the new
 * version dropped is ignored, a field it added takes its default.
 *
 * THE FILE (`.jhbackup`) is gzipped NDJSON, one JSON object per line:
 *
 *   {"format":"job-hunter-backup","formatVersion":1,"appVersion":..,"tables":[..],"schema":{..}}
 *   {"t":"Job","r":{...one row...}}
 *   ...
 *   {"end":true,"counts":{"Job":612,...}}
 *
 * Tables are written parents first (the order foreign keys need), so an import
 * can insert as it reads. Bytes are base64, BigInt and Decimal are strings,
 * dates are ISO strings. The end line is what proves a file was not cut short.
 *
 * Everything is driven by Prisma's own model metadata (DMMF), so a new model
 * is included automatically - there is no table list here to keep up to date.
 */

export const FORMAT = "job-hunter-backup";
export const FORMAT_VERSION = 1;
export const APP_VERSION: string = pkg.version;
export const EXTENSION = ".jhbackup";

/**
 * Tables that are optional in a download. The harvest archive is every advert
 * any search has seen - research data, over two-thirds of the database by size,
 * and nothing in the board depends on it.
 */
export const OPTIONAL_TABLES = ["HarvestAdvert", "HarvestFile"] as const;

/* ------------------------------------------------------------- the schema */

type Field = {
  name: string;
  type: string;
  kind: string;
  isList: boolean;
  isRequired: boolean;
  /** Has a @default, or is @updatedAt - either way it may be left out. */
  optionalOnCreate: boolean;
};

export type Table = {
  name: string;
  /** The PrismaClient property: `Job` -> `job`. */
  delegate: string;
  primaryKey: string[];
  scalars: Field[];
  /** Tables this one holds a foreign key to. */
  parents: string[];
  hasBytes: boolean;
};

let cachedTables: Table[] | null = null;

/** Every model, parents before children. */
export function tables(): Table[] {
  if (cachedTables) return cachedTables;

  const models = Prisma.dmmf.datamodel.models;
  const byName = new Map<string, Table>();
  for (const m of models) {
    const scalars: Field[] = m.fields
      .filter((f) => f.kind === "scalar" || f.kind === "enum")
      .map((f) => ({
        name: f.name,
        type: f.type,
        kind: f.kind,
        isList: f.isList,
        isRequired: f.isRequired,
        optionalOnCreate: f.hasDefaultValue || Boolean(f.isUpdatedAt) || !f.isRequired || f.isList,
      }));
    const parents = m.fields
      .filter((f) => f.kind === "object" && (f.relationFromFields?.length ?? 0) > 0 && f.type !== m.name)
      .map((f) => f.type);
    const idField = m.fields.find((f) => f.isId)?.name;
    byName.set(m.name, {
      name: m.name,
      delegate: m.name.charAt(0).toLowerCase() + m.name.slice(1),
      primaryKey: m.primaryKey?.fields ? [...m.primaryKey.fields] : idField ? [idField] : [],
      scalars,
      parents: [...new Set(parents)],
      hasBytes: scalars.some((f) => f.type === "Bytes"),
    });
  }

  // Kahn's algorithm, alphabetical within a level so the order is stable.
  const order: Table[] = [];
  const placed = new Set<string>();
  const pending = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  while (pending.length) {
    const i = pending.findIndex((t) => t.parents.every((p) => placed.has(p) || !byName.has(p)));
    if (i < 0) throw new Error(`Circular foreign keys between: ${pending.map((t) => t.name).join(", ")}`);
    const [t] = pending.splice(i, 1);
    order.push(t);
    placed.add(t.name);
  }
  cachedTables = order;
  return order;
}

function tableMap() {
  return new Map(tables().map((t) => [t.name, t]));
}

/* ------------------------------------------------------- rows, both ways */

type Row = Record<string, unknown>;

function encodeValue(v: unknown, f: Field): unknown {
  if (v == null) return v;
  switch (f.type) {
    case "Bytes":
      return Buffer.from(v as Uint8Array).toString("base64");
    case "BigInt":
      return f.isList ? (v as bigint[]).map(String) : String(v);
    case "Decimal":
      return f.isList ? (v as Prisma.Decimal[]).map(String) : String(v);
    default:
      return v; // Dates serialise as ISO strings, Json as itself
  }
}

function encodeRow(row: Row, t: Table): Row {
  const out: Row = {};
  for (const f of t.scalars) out[f.name] = encodeValue(row[f.name], f);
  return out;
}

function decodeValue(v: unknown, f: Field): unknown {
  if (v == null) {
    // A nullable Json column refuses a bare null - it has to be told which null.
    if (f.type === "Json" && !f.isList) return f.isRequired ? Prisma.JsonNull : Prisma.DbNull;
    return null;
  }
  switch (f.type) {
    case "DateTime":
      return f.isList ? (v as string[]).map((s) => new Date(s)) : new Date(v as string);
    case "Bytes":
      return Buffer.from(v as string, "base64");
    case "BigInt":
      return f.isList ? (v as string[]).map((s) => BigInt(s)) : BigInt(v as string);
    case "Decimal":
      return f.isList ? (v as string[]).map((s) => new Prisma.Decimal(s)) : new Prisma.Decimal(v as string);
    default:
      return v;
  }
}

/** A backup row, reshaped for THIS version's schema. */
function decodeRow(row: Row, t: Table): Row {
  const out: Row = {};
  for (const f of t.scalars) {
    if (f.name in row) out[f.name] = decodeValue(row[f.name], f);
  }
  return out;
}

/* ----------------------------------------------------------------- export */

export type Manifest = {
  format: typeof FORMAT;
  formatVersion: number;
  appVersion: string;
  createdAt: string;
  host: string;
  /** In the order they appear in the file. */
  tables: string[];
  /** Table -> the field names written for it. */
  schema: Record<string, string[]>;
};

type Db = PrismaClient | Prisma.TransactionClient;
type Delegate = {
  count: () => Promise<number>;
  findMany: (args: object) => Promise<Row[]>;
  deleteMany: () => Promise<{ count: number }>;
  createMany: (args: { data: Row[] }) => Promise<{ count: number }>;
};
const delegate = (db: Db, t: Table) => (db as unknown as Record<string, Delegate>)[t.delegate];

export type ExportOptions = { includeOptional: boolean };

export function exportTables(opts: ExportOptions): Table[] {
  return tables().filter(
    (t) => opts.includeOptional || !(OPTIONAL_TABLES as readonly string[]).includes(t.name),
  );
}

/**
 * Write a backup through `sink`, one line at a time. Pass a transaction client
 * opened REPEATABLE READ and the file is one consistent snapshot even while the
 * app keeps writing.
 */
export async function writeBackup(
  db: Db,
  sink: (line: string) => Promise<void>,
  opts: ExportOptions,
  onTable?: (table: string, rows: number) => void,
): Promise<Record<string, number>> {
  const list = exportTables(opts);
  const manifest: Manifest = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    appVersion: APP_VERSION,
    createdAt: new Date().toISOString(),
    host: os.hostname(),
    tables: list.map((t) => t.name),
    schema: Object.fromEntries(list.map((t) => [t.name, t.scalars.map((f) => f.name)])),
  };
  await sink(jsonLine(manifest));

  const counts: Record<string, number> = {};
  for (const t of list) {
    const d = delegate(db, t);
    // Bytes columns hold whole PDFs and CV files, so read those a few at a time.
    const take = t.hasBytes ? 20 : 500;
    const orderBy = t.primaryKey.map((k) => ({ [k]: "asc" }));
    let n = 0;
    for (let skip = 0; ; skip += take) {
      const rows = await d.findMany({ skip, take, orderBy });
      for (const r of rows) await sink(jsonLine({ t: t.name, r: encodeRow(r, t) }));
      n += rows.length;
      if (rows.length < take) break;
    }
    counts[t.name] = n;
    onTable?.(t.name, n);
  }
  await sink(jsonLine({ end: true, counts }));
  return counts;
}

/**
 * One line of a backup. JSON.stringify leaves U+2028 and U+2029 unescaped
 * inside strings, and some line readers (Node 24's readline among them) split
 * on them, so they are written as \u escapes - which JSON.parse reads back as
 * the same characters.
 */
const jsonLine = (v: unknown) =>
  JSON.stringify(v).replace(/[\u2028\u2029]/g, (c) => (c === "\u2028" ? "\\u2028" : "\\u2029")) + "\n";

/**
 * A gzip stream with an awaitable, back-pressured `write`. Piped into `out`
 * when given; otherwise read `gz` itself (an HTTP response body).
 */
export function gzipSink(out?: NodeJS.WritableStream) {
  const gz = zlib.createGzip({ level: 6 });
  if (out) gz.pipe(out);
  const write = (line: string) =>
    new Promise<void>((resolve, reject) => {
      if (gz.destroyed) return reject(new Error("The download was cancelled."));
      gz.write(line, (err) => (err ? reject(err) : undefined));
      if (gz.writableNeedDrain) gz.once("drain", resolve);
      else resolve();
    });
  const end = () => new Promise<void>((resolve) => gz.end(resolve));
  return { gz, write, end };
}

/** Run a whole export inside one read-only snapshot. */
export async function snapshotBackup(
  prisma: PrismaClient,
  sink: (line: string) => Promise<void>,
  opts: ExportOptions,
  onTable?: (table: string, rows: number) => void,
) {
  return prisma.$transaction((tx) => writeBackup(tx, sink, opts, onTable), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    maxWait: 15_000,
    timeout: 60 * 60_000,
  });
}

/** Write a backup straight to a file - the safety copy taken before an import. */
export async function backupToFile(prisma: PrismaClient, file: string, opts: ExportOptions) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const partial = `${file}.partial`;
  const out = fs.createWriteStream(partial);
  const done = new Promise<void>((resolve, reject) => {
    out.on("finish", resolve);
    out.on("error", reject);
  });
  const { write, end } = gzipSink(out);
  try {
    const counts = await snapshotBackup(prisma, write, opts);
    await end();
    await done;
    await fs.promises.rename(partial, file);
    return counts;
  } catch (e) {
    out.destroy();
    await fs.promises.rm(partial, { force: true });
    throw e;
  }
}

export function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/* ----------------------------------------------------------------- import */

type Line = { manifest?: Manifest; table?: string; row?: Row; end?: Record<string, number> };

/** Read a backup file line by line. Throws on a file that is not one. */
async function* readBackup(file: string): AsyncGenerator<Line> {
  const gunzip = zlib.createGunzip();
  const input = fs.createReadStream(file).pipe(gunzip);
  let first = true;
  try {
    for await (const text of splitLines(input)) {
      if (!text) continue;
      let obj: Record<string, unknown>;
      try {
        obj = JSON.parse(text);
      } catch {
        throw new Error("The file is damaged - a line in it is not valid JSON.");
      }
      if (first) {
        first = false;
        if (obj.format !== FORMAT) throw new Error("This is not a Waypoint backup file.");
        if (typeof obj.formatVersion !== "number" || obj.formatVersion > FORMAT_VERSION) {
          throw new Error(
            `This backup was made by a newer version of the app (format ${obj.formatVersion}). Update the app, then import it.`,
          );
        }
        yield { manifest: obj as unknown as Manifest };
        continue;
      }
      if (obj.end) {
        yield { end: obj.counts as Record<string, number> };
        continue;
      }
      yield { table: obj.t as string, row: obj.r as Row };
    }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "Z_DATA_ERROR" || code === "Z_BUF_ERROR" || code === "ERR_INVALID_ARG_TYPE") {
      throw new Error(first ? "This is not a Waypoint backup file." : "The file is damaged or was cut short.");
    }
    throw e;
  } finally {
    input.destroy();
  }
}

/**
 * Split a stream on "\n" and nothing else.
 *
 * Not readline: from Node 24 - the Node inside the desktop app - readline also
 * breaks lines at U+2028 and U+2029. Six LinkedIn adverts in the harvest
 * archive carry a U+2028, so a sound backup made on Node 22 read as "damaged"
 * in the desktop app (found importing the live data into it, 2026-11-21).
 * Splitting here reads every backup ever written, escaped or not.
 */
async function* splitLines(input: NodeJS.ReadableStream): AsyncGenerator<string> {
  const decoder = new TextDecoder("utf-8");
  let rest = "";
  for await (const chunk of input as AsyncIterable<Buffer>) {
    rest += decoder.decode(chunk, { stream: true });
    let start = 0;
    let at: number;
    while ((at = rest.indexOf("\n", start)) >= 0) {
      yield rest.slice(start, at);
      start = at + 1;
    }
    rest = rest.slice(start);
  }
  rest += decoder.decode();
  if (rest) yield rest;
}

export type Inspection = {
  manifest: Manifest;
  counts: Record<string, number>;
  /** Tables in the backup that this version no longer has - skipped. */
  unknownTables: string[];
  /** Fields in the backup this version no longer has - dropped. */
  droppedFields: { table: string; field: string }[];
  /** Fields this version requires that the backup does not carry - fatal. */
  missingRequired: { table: string; field: string }[];
  /** Tables this version has that the backup does not - left as they are. */
  untouchedTables: string[];
};

/** Read the whole file once and say what an import would do, without doing it. */
export async function inspectBackup(file: string): Promise<Inspection> {
  let manifest: Manifest | null = null;
  let end: Record<string, number> | null = null;
  const seen: Record<string, number> = {};
  for await (const line of readBackup(file)) {
    if (line.manifest) manifest = line.manifest;
    else if (line.end) end = line.end;
    else if (line.table) seen[line.table] = (seen[line.table] ?? 0) + 1;
  }
  if (!manifest) throw new Error("The file is empty.");
  if (!end) throw new Error("The file was cut short - it has no end marker, so it is not a complete backup.");
  for (const [t, n] of Object.entries(end)) {
    if ((seen[t] ?? 0) !== n) {
      throw new Error(`The file is damaged: it should hold ${n} ${t} rows and holds ${seen[t] ?? 0}.`);
    }
  }

  const here = tableMap();
  const unknownTables = manifest.tables.filter((t) => !here.has(t));
  const droppedFields: Inspection["droppedFields"] = [];
  const missingRequired: Inspection["missingRequired"] = [];
  for (const name of manifest.tables) {
    const t = here.get(name);
    if (!t) continue;
    const theirs = new Set(manifest.schema[name] ?? []);
    const ours = new Set(t.scalars.map((f) => f.name));
    for (const f of theirs) if (!ours.has(f)) droppedFields.push({ table: name, field: f });
    for (const f of t.scalars) {
      if (!theirs.has(f.name) && !f.optionalOnCreate) missingRequired.push({ table: name, field: f.name });
    }
  }
  const untouchedTables = tables()
    .map((t) => t.name)
    .filter((t) => !manifest!.tables.includes(t));

  return { manifest, counts: end, unknownTables, droppedFields, missingRequired, untouchedTables };
}

export type Progress = { table: string; done: number; total: number };

/**
 * Replace the data in every table the backup holds with the backup's rows.
 *
 * One transaction: the wipe and every insert commit together or not at all, so
 * a damaged file or a refused row leaves the database exactly as it was. Tables
 * the backup does not hold (the harvest archive, when it was left out) are not
 * touched.
 */
export async function restoreBackup(
  prisma: PrismaClient,
  file: string,
  inspection: Inspection,
  onProgress: (p: Progress) => void,
): Promise<Record<string, number>> {
  if (inspection.missingRequired.length) {
    const f = inspection.missingRequired[0];
    throw new Error(`The backup has no ${f.table}.${f.field}, which this version requires.`);
  }
  const here = tableMap();
  const targets = tables().filter((t) => inspection.manifest.tables.includes(t.name));
  const order = new Map(targets.map((t, i) => [t.name, i]));

  return prisma.$transaction(
    async (tx) => {
      // Children first, so no foreign key is left pointing at nothing.
      for (const t of [...targets].reverse()) await delegate(tx, t).deleteMany();

      const written: Record<string, number> = {};
      let current: Table | null = null;
      let batch: Row[] = [];
      let batchBytes = 0;
      let lastOrder = -1;

      const flush = async () => {
        if (!current || !batch.length) return;
        await delegate(tx, current).createMany({ data: batch });
        written[current.name] = (written[current.name] ?? 0) + batch.length;
        onProgress({ table: current.name, done: written[current.name], total: inspection.counts[current.name] ?? 0 });
        batch = [];
        batchBytes = 0;
      };

      for await (const line of readBackup(file)) {
        if (!line.table || !line.row) continue;
        const t = here.get(line.table);
        if (!t) continue; // a table this version dropped

        if (current?.name !== t.name) {
          await flush();
          const o = order.get(t.name) ?? -1;
          if (o < lastOrder) {
            throw new Error(`The backup lists ${t.name} after a table that depends on it, so it cannot be loaded in one pass.`);
          }
          lastOrder = o;
          current = t;
          onProgress({ table: t.name, done: 0, total: inspection.counts[t.name] ?? 0 });
        }
        const row = decodeRow(line.row, t);
        batch.push(row);
        // A rough size - a row with a PDF in it should not sit in a batch of 500.
        batchBytes += t.hasBytes ? JSON.stringify(line.row).length : 0;
        if (batch.length >= 500 || batchBytes > 16_000_000) await flush();
      }
      await flush();
      for (const t of targets) written[t.name] ??= 0;
      return written;
    },
    { maxWait: 15_000, timeout: 60 * 60_000 },
  );
}

/** Row counts for every table in this database right now. */
export async function currentCounts(prisma: PrismaClient): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of tables()) out[t.name] = await delegate(prisma, t).count();
  return out;
}

/* ------------------------------------------------------- the import queue */

/**
 * An upload is held in the temp folder between "check it" and "import it", so
 * the preview the user confirms is of the exact bytes that will be loaded.
 */
const TOKEN_RE = /^[a-f0-9]{24}$/;

export function uploadPath(token: string) {
  if (!TOKEN_RE.test(token)) throw new Error("Bad upload token.");
  return path.join(os.tmpdir(), `job-hunter-import-${token}${EXTENSION}`);
}

/** Only one import at a time - two would wipe each other's rows. */
let restoring = false;
export function claimRestore() {
  if (restoring) return false;
  restoring = true;
  return true;
}
export function releaseRestore() {
  restoring = false;
}
