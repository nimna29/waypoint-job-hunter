/**
 * The vault - every personal file in this repo, held in the database.
 *
 * Planned in docs/storage-migration-plan.md (2026-11-01), built 2026-11-02.
 * The repo is becoming a public app, so the CVs, letters, profile, research and
 * practice decks cannot stay in git. The database is their home instead: one
 * pg_dump holds every one of them, with every revision ever pushed. The files
 * also stay on disk, gitignored, so cv:build, note:add and the rest keep
 * working on real files exactly as before.
 *
 *   cd web
 *   npm run vault -- status                  # what differs between disk and the database
 *   npm run vault -- push [--dry-run]        # disk -> database, a new revision per changed file
 *   npm run vault -- pull [--dry-run]        # database -> disk (a fresh clone, or after a restore)
 *   npm run vault -- verify [--deep]         # prove every file is in the database, hash for hash
 *   npm run vault -- ls [prefix]             # what the database holds
 *   npm run vault -- get <path> [--rev n] [--out file]
 *   npm run vault -- log <path>              # every revision of one file
 *   npm run vault -- search <text>           # full-text search across every text file
 *   npm run vault -- export --out <file.zip> # a plain-file snapshot, read from the database
 *
 * SAFETY. `.vault-state.json` (gitignored) remembers the hash of every file at
 * the last push or pull. That is how push tells "I changed this file" from
 * "someone else changed the database", and how pull tells "this file is
 * missing because it was never pulled" from "I deleted it". Whenever both
 * sides changed, the file is reported as a conflict and left alone; --force
 * picks the side the command is moving towards.
 *
 * Nothing is ever deleted from the database. A file deleted on disk is marked
 * deleted with a revision, and `get --rev` still returns any old version.
 */
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { C, has, isEntry, val } from "./sources/lib";
import { asText, blobStore, docBytes, sha256 } from "../src/lib/storage";
import { DATA_ROOT } from "../src/lib/paths";

/** The data folder (lib/paths.ts), or --root <dir> to push from / pull into / verify another folder. */
export const ROOT = val("root") ? path.resolve(val("root")!) : DATA_ROOT;
const STATE_FILE = path.join(ROOT, ".vault-state.json");

/* ------------------------------------------------------------------- scope */

/**
 * What is personal. Folders are walked recursively; files are single paths.
 * Job uploads (data/uploads) are NOT here - each one is already an Attachment
 * row with its own bytes and hash. Raw harvests (data/sources) are a 30-day
 * cache, so only their spend ledgers are kept.
 */
export const SCOPE_DIRS = [
  ".claude",
  "applications",
  "assessments",
  "content",
  "data/certs",
  "data/inbox",
  "docs",
  "profile",
];
export const SCOPE_FILES = [
  "CLAUDE.md",
  "HANDOFF.md",
  /* README.md left the list 2026-11-22: in this repository it is the public,
     tracked README, not a personal file. An older vault copy of a personal
     README is simply out of scope now - kept in the database, never written
     over the public one. */
  "data/board.md",
];
/**
 * Documents kept loose in the data folder itself - a CV as PDF and Word, a
 * writing sample. Matched by type rather than by name, so no one's file name
 * is written into the code (2026-11-21).
 */
const SCOPE_ROOT_FILE = /^[^/]+\.(pdf|docx|txt)$/i;
/** Spend ledgers and the last harvest summary - not in git, but worth a backup. */
const SCOPE_STATE = /^data\/sources\/(\.usage-[\w-]+\.json|\.harvest-last\.json)$/;

const SKIP_NAME = /^(~\$.*|\.env.*|Thumbs\.db|desktop\.ini|\.DS_Store|node_modules|\.git|\.next.*)$/i;

function walk(rel: string, out: string[]) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return;
  const st = fs.statSync(abs);
  if (st.isFile()) {
    out.push(rel.split(path.sep).join("/"));
    return;
  }
  for (const name of fs.readdirSync(abs)) {
    if (SKIP_NAME.test(name)) continue;
    walk(path.join(rel, name), out);
  }
}

/** Every in-scope file currently on disk, as repo-relative forward-slash paths. */
export function diskInventory(): string[] {
  const out: string[] = [];
  for (const d of SCOPE_DIRS) walk(d, out);
  for (const f of SCOPE_FILES) walk(f, out);
  for (const e of fs.existsSync(ROOT) ? fs.readdirSync(ROOT, { withFileTypes: true }) : []) {
    if (e.isFile() && !SKIP_NAME.test(e.name) && SCOPE_ROOT_FILE.test(e.name)) out.push(e.name);
  }
  const sources = path.join(ROOT, "data", "sources");
  if (fs.existsSync(sources)) {
    for (const name of fs.readdirSync(sources)) {
      const rel = `data/sources/${name}`;
      if (SCOPE_STATE.test(rel)) out.push(rel);
    }
  }
  return [...new Set(out)].sort();
}

/**
 * A vault path is relative, forward-slashed and stays inside the data folder.
 * Paths come back out of the DATABASE on a pull - and the database can come
 * from an imported .jhbackup - so "profile/../../../x" must never be written:
 * it starts with "profile/" and would land anywhere the user can write (the
 * 2026-11-21 security review). Checked here, and again at the write itself.
 */
const isPlainRelative = (p: string) =>
  !!p &&
  !p.startsWith("/") &&
  !/[\\:\0]/.test(p) &&
  p.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");

export const inScope = (p: string) =>
  isPlainRelative(p) &&
  (SCOPE_FILES.includes(p) ||
    SCOPE_STATE.test(p) ||
    SCOPE_ROOT_FILE.test(p) ||
    SCOPE_DIRS.some((d) => p.startsWith(d + "/")));

/** The absolute path of a vault path, refusing anything outside ROOT. */
function insideRoot(rel: string): string {
  const abs = path.resolve(ROOT, rel);
  if (!isPlainRelative(rel) || !abs.startsWith(path.resolve(ROOT) + path.sep)) {
    throw new Error(`Refusing a path outside the data folder: ${JSON.stringify(rel)}`);
  }
  return abs;
}

/* ------------------------------------------------------------------- state */

type State = { at: string; files: Record<string, string> };

function readState(): State {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as State;
  } catch {
    return { at: "", files: {} };
  }
}

function writeState(s: State) {
  s.at = new Date().toISOString();
  const sorted: Record<string, string> = {};
  for (const k of Object.keys(s.files).sort()) sorted[k] = s.files[k];
  s.files = sorted;
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 1) + "\n");
}

const readDisk = (p: string) => fs.readFileSync(path.join(ROOT, p));

/* -------------------------------------------------------------------- diff */

type Live = { id: string; path: string; sha256: string; rev: number; deletedAt: Date | null };

type Row = {
  path: string;
  disk: string | null; // sha on disk
  db: string | null; // sha of the live doc (null if absent or deleted)
  base: string | null; // sha at the last sync
  dbDeleted: boolean;
  action:
    | "same"
    | "new-on-disk" // push creates
    | "changed-on-disk" // push revises
    | "deleted-on-disk" // push marks deleted
    | "changed-in-db" // pull writes
    | "missing-on-disk" // pull writes (never synced here)
    | "deleted-in-db" // pull removes the local file? no - reported only
    | "conflict";
};

/** `only` limits the comparison to those repo-relative paths (pushFiles). */
async function diff(prisma: PrismaClient, only?: string[]): Promise<{ rows: Row[]; docs: Map<string, Live> }> {
  const state = readState();
  const docs = new Map<string, Live>();
  for (const d of await prisma.doc.findMany({
    where: only ? { path: { in: only } } : undefined,
    select: { id: true, path: true, sha256: true, rev: true, deletedAt: true },
  })) {
    docs.set(d.path, d);
  }
  const disk = new Map<string, string>();
  const onDisk = only ? only.filter((p) => fs.existsSync(path.join(ROOT, p))) : diskInventory();
  for (const p of onDisk) disk.set(p, sha256(readDisk(p)));

  const paths = new Set<string>([...disk.keys(), ...[...docs.keys()].filter(inScope)]);
  const rows: Row[] = [];
  for (const p of [...paths].sort()) {
    const d = docs.get(p);
    const dk = disk.get(p) ?? null;
    const db = d && !d.deletedAt ? d.sha256 : null;
    const base = state.files[p] ?? null;
    let action: Row["action"];
    if (dk === db) action = "same";
    else if (dk && !d) action = "new-on-disk";
    else if (dk && d?.deletedAt) action = base === null ? "new-on-disk" : "conflict";
    else if (dk && db) {
      if (base === db) action = "changed-on-disk";
      else if (base === dk) action = "changed-in-db";
      else action = "conflict";
    } else if (!dk && db) action = base === db ? "deleted-on-disk" : base === null ? "missing-on-disk" : "conflict";
    else action = "same"; // deleted in both
    rows.push({ path: p, disk: dk, db, base, dbDeleted: !!d?.deletedAt, action });
  }
  return { rows, docs };
}

/* ------------------------------------------------------------------ writes */

async function store(prisma: PrismaClient, p: string, bytes: Buffer, source: string, existing?: Live) {
  const blobs = blobStore(prisma);
  const hash = sha256(bytes);
  const text = asText(bytes);
  const content =
    text !== null
      ? { kind: "text", text, blobSha: null }
      : { kind: "blob", text: null, blobSha: await blobs.put(bytes) };
  await prisma.$transaction(async (tx) => {
    const rev = existing ? existing.rev + 1 : 1;
    const doc = existing
      ? await tx.doc.update({
          where: { id: existing.id },
          data: { ...content, sha256: hash, size: bytes.length, rev, deletedAt: null },
        })
      : await tx.doc.create({ data: { path: p, ...content, sha256: hash, size: bytes.length, rev } });
    await tx.docRevision.create({
      data: { docId: doc.id, rev, text: content.text, blobSha: content.blobSha, sha256: hash, size: bytes.length, source },
    });
  });
}

/* ---------------------------------------------------------------- commands */

const label: Record<Row["action"], string> = {
  same: "same",
  "new-on-disk": `${C.green}new on disk${C.reset}`,
  "changed-on-disk": `${C.green}changed on disk${C.reset}`,
  "deleted-on-disk": `${C.yellow}deleted on disk${C.reset}`,
  "changed-in-db": `${C.cyan}changed in the database${C.reset}`,
  "missing-on-disk": `${C.cyan}missing on disk${C.reset}`,
  "deleted-in-db": `${C.yellow}deleted in the database${C.reset}`,
  conflict: `${C.red}CONFLICT - both sides changed${C.reset}`,
};

function summarise(rows: Row[]) {
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.action, (by.get(r.action) ?? 0) + 1);
  return [...by.entries()].map(([k, n]) => `${n} ${k}`).join(", ");
}

async function status(prisma: PrismaClient) {
  const { rows } = await diff(prisma);
  const changed = rows.filter((r) => r.action !== "same");
  for (const r of changed) console.log(`  ${label[r.action].padEnd(40)} ${r.path}`);
  console.log(`\n${C.bold}${rows.length} files${C.reset} - ${summarise(rows)}`);
  if (changed.some((r) => ["new-on-disk", "changed-on-disk", "deleted-on-disk"].includes(r.action)))
    console.log(`${C.dim}Save them with: npm run vault -- push${C.reset}`);
  if (changed.some((r) => ["changed-in-db", "missing-on-disk"].includes(r.action)))
    console.log(`${C.dim}Bring them down with: npm run vault -- pull${C.reset}`);
}

async function push(prisma: PrismaClient, dryRun: boolean, force: boolean, source: string, only?: string[]) {
  const { rows, docs } = await diff(prisma, only);
  const state = readState();
  let written = 0;
  let deleted = 0;
  const skipped: Row[] = [];
  for (const r of rows) {
    let act = r.action;
    if (act === "conflict" && force) act = r.disk ? "changed-on-disk" : "deleted-on-disk";
    if (act === "same") {
      if (r.disk) state.files[r.path] = r.disk;
      continue;
    }
    if (act === "new-on-disk" || act === "changed-on-disk") {
      console.log(`  ${dryRun ? "would store" : "stored"}  ${r.path}`);
      if (!dryRun) {
        const bytes = readDisk(r.path);
        await store(prisma, r.path, bytes, source, docs.get(r.path));
        state.files[r.path] = sha256(bytes);
      }
      written++;
    } else if (act === "deleted-on-disk") {
      console.log(`  ${dryRun ? "would mark deleted" : "marked deleted"}  ${r.path}`);
      if (!dryRun) {
        const d = docs.get(r.path)!;
        await prisma.$transaction([
          prisma.doc.update({ where: { id: d.id }, data: { deletedAt: new Date(), rev: d.rev + 1 } }),
          prisma.docRevision.create({
            data: { docId: d.id, rev: d.rev + 1, sha256: "", size: 0, source: "delete" },
          }),
        ]);
        delete state.files[r.path];
      }
      deleted++;
    } else {
      skipped.push(r);
    }
  }
  if (!dryRun) writeState(state);
  console.log(`\n${C.bold}${dryRun ? "Would store" : "Stored"} ${written}${C.reset}, ${dryRun ? "would mark" : "marked"} ${deleted} deleted.`);
  const conflicts = skipped.filter((r) => r.action === "conflict");
  if (conflicts.length) {
    console.log(`${C.red}${conflicts.length} conflict(s) left alone${C.reset} - the database changed since your last pull:`);
    for (const r of conflicts) console.log(`  ${r.path}`);
    console.log(`${C.dim}Look at both, then --force to keep the disk copy (the database copy stays as a revision).${C.reset}`);
    process.exitCode = 1;
  }
  const behind = skipped.filter((r) => r.action !== "conflict");
  if (behind.length) console.log(`${C.dim}${behind.length} file(s) are newer in the database - npm run vault -- pull${C.reset}`);
}

/**
 * Push just these files - called by cv:build and letter:build the moment they
 * write, so a new CV is in the database without waiting for anyone to
 * remember `vault push`. Same conflict rules as a full push. Never throws: a
 * build that worked must not fail because Docker is down - it says so, and
 * the next push (the Stop hook, the backup button) catches the file up.
 */
export async function pushFiles(absPaths: string[], source: string): Promise<void> {
  const rels = [
    ...new Set(absPaths.map((a) => path.relative(ROOT, path.resolve(a)).split(path.sep).join("/"))),
  ].filter(inScope);
  if (!rels.length) return;
  const prisma = new PrismaClient();
  try {
    console.log(`\n${C.bold}Vault${C.reset}`);
    await push(prisma, false, false, source, rels);
  } catch (e) {
    const msg = e instanceof Error ? e.message.trim().split("\n").pop() : String(e);
    console.log(
      `${C.yellow}Not saved to the vault:${C.reset} ${msg}` +
        `\n${C.dim}The file is on disk; run npm run vault -- push once the database is up.${C.reset}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

async function pull(prisma: PrismaClient, dryRun: boolean, force: boolean) {
  const { rows, docs } = await diff(prisma);
  const state = readState();
  const blobs = blobStore(prisma);
  let written = 0;
  const conflicts: Row[] = [];
  for (const r of rows) {
    let act = r.action;
    if (act === "same") {
      if (r.disk) state.files[r.path] = r.disk;
      continue;
    }
    if (act === "conflict" && force && r.db) act = "changed-in-db";
    if (act === "conflict") {
      conflicts.push(r);
      continue;
    }
    if (act !== "changed-in-db" && act !== "missing-on-disk") continue;
    console.log(`  ${dryRun ? "would write" : "wrote"}  ${r.path}`);
    if (!dryRun) {
      const d = await prisma.doc.findUniqueOrThrow({ where: { id: docs.get(r.path)!.id } });
      const bytes = await docBytes(blobs, d);
      if (!bytes || sha256(bytes) !== d.sha256) throw new Error(`${r.path}: the stored copy does not match its hash`);
      const abs = insideRoot(r.path);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, bytes);
      state.files[r.path] = d.sha256;
    }
    written++;
  }
  if (!dryRun) writeState(state);
  console.log(`\n${C.bold}${dryRun ? "Would write" : "Wrote"} ${written}${C.reset} file(s).`);
  if (conflicts.length) {
    console.log(`${C.red}${conflicts.length} conflict(s) left alone${C.reset} - the file on disk changed too:`);
    for (const r of conflicts) console.log(`  ${r.path}`);
    console.log(`${C.dim}--force overwrites the disk copy with the database one.${C.reset}`);
    process.exitCode = 1;
  }
  const ahead = rows.filter((r) => ["new-on-disk", "changed-on-disk", "deleted-on-disk"].includes(r.action));
  if (ahead.length) console.log(`${C.dim}${ahead.length} file(s) on disk are not saved yet - npm run vault -- push${C.reset}`);
}

/**
 * The gate. Every in-scope file on disk must be in the database with the same
 * hash, and every stored copy must hash to what it claims - recomputed from the
 * bytes, never trusted from the column. --deep also re-hashes every revision.
 * Attachments are checked the same way, because they are the other half of
 * what a restore must bring back.
 */
async function verify(prisma: PrismaClient, deep: boolean) {
  const blobs = blobStore(prisma);
  const problems: string[] = [];
  const disk = diskInventory();
  const docs = new Map(
    (await prisma.doc.findMany({ where: { deletedAt: null } })).map((d) => [d.path, d] as const),
  );

  let checked = 0;
  for (const p of disk) {
    const d = docs.get(p);
    const want = sha256(readDisk(p));
    if (!d) problems.push(`missing      ${p}`);
    else if (d.sha256 !== want) problems.push(`differs      ${p}`);
    checked++;
  }
  let stored = 0;
  for (const d of docs.values()) {
    const bytes = await docBytes(blobs, d);
    if (!bytes) problems.push(`no content   ${d.path}`);
    else if (sha256(bytes) !== d.sha256 || bytes.length !== d.size) problems.push(`corrupt      ${d.path}`);
    stored++;
  }

  let revs = 0;
  if (deep) {
    for (const r of await prisma.docRevision.findMany({ where: { source: { not: "delete" } }, include: { doc: { select: { path: true } } } })) {
      const kind = r.text !== null ? "text" : "blob";
      const bytes = await docBytes(blobs, { kind, text: r.text, blobSha: r.blobSha });
      if (!bytes || sha256(bytes) !== r.sha256) problems.push(`bad revision ${r.doc.path} rev ${r.rev}`);
      revs++;
    }
    for (const b of await prisma.blob.findMany({ select: { sha256: true } })) {
      const bytes = await blobs.get(b.sha256);
      if (!bytes || sha256(bytes) !== b.sha256) problems.push(`bad blob     ${b.sha256}`);
    }
  }

  let atts = 0;
  let attBytes = 0;
  const attRows = await prisma.$queryRaw<{ id: string; filename: string; sha256: string | null; size: number; real: string | null; len: number | null }[]>`
    select id, filename, sha256, size, encode(sha256(data), 'hex') as real, octet_length(data) as len from "Attachment"`;
  for (const a of attRows) {
    atts++;
    if (a.real === null) problems.push(`attachment has no bytes  ${a.filename} (${a.id})`);
    else if (a.sha256 !== a.real || a.len !== a.size) problems.push(`attachment corrupt       ${a.filename} (${a.id})`);
    else attBytes++;
  }

  const priority = await prisma.appState.findUnique({ where: { key: "priority" } });

  console.log(`${C.bold}Vault verify${C.reset} ${C.dim}${process.env.DATABASE_URL?.replace(/\/\/[^@]*@/, "//***@")}${C.reset}`);
  console.log(`  files on disk checked    ${checked}`);
  console.log(`  stored files re-hashed   ${stored}`);
  if (deep) console.log(`  revisions re-hashed      ${revs}`);
  console.log(`  attachments re-hashed    ${attBytes}/${atts}`);
  console.log(`  Apply next list          ${priority ? "present" : `${C.yellow}absent${C.reset}`}`);
  if (problems.length) {
    console.log(`\n${C.red}${C.bold}${problems.length} problem(s)${C.reset}`);
    for (const p of problems.slice(0, 50)) console.log(`  ${p}`);
    if (problems.length > 50) console.log(`  ... and ${problems.length - 50} more`);
    process.exitCode = 1;
  } else {
    console.log(`\n${C.green}${C.bold}PASS${C.reset} - zero missing, zero mismatched.`);
  }
}

async function ls(prisma: PrismaClient, prefix: string) {
  const docs = await prisma.doc.findMany({
    where: { path: { startsWith: prefix }, deletedAt: has("deleted") ? { not: null } : null },
    select: { path: true, size: true, rev: true, kind: true, updatedAt: true },
    orderBy: { path: "asc" },
  });
  for (const d of docs)
    console.log(`${String(d.size).padStart(9)}  r${String(d.rev).padEnd(3)} ${d.kind === "blob" ? "B" : " "} ${d.path}`);
  console.log(`${C.dim}${docs.length} file(s)${C.reset}`);
}

async function get(prisma: PrismaClient, p: string) {
  const doc = await prisma.doc.findUnique({ where: { path: p } });
  if (!doc) throw new Error(`Not in the vault: ${p}`);
  const revArg = val("rev");
  const src = revArg
    ? await prisma.docRevision.findUnique({ where: { docId_rev: { docId: doc.id, rev: Number(revArg) } } })
    : doc;
  if (!src) throw new Error(`${p} has no revision ${revArg}`);
  const bytes = await docBytes(blobStore(prisma), { kind: src.text !== null ? "text" : "blob", text: src.text, blobSha: src.blobSha });
  if (!bytes) throw new Error(`${p}: no content at that revision`);
  const out = val("out");
  if (out) {
    fs.writeFileSync(out, bytes);
    console.log(`Wrote ${bytes.length} bytes to ${out}`);
  } else if (asText(bytes) !== null) process.stdout.write(bytes);
  else throw new Error(`${p} is binary - use --out <file>`);
}

async function log(prisma: PrismaClient, p: string) {
  const doc = await prisma.doc.findUnique({ where: { path: p }, include: { revisions: { orderBy: { rev: "desc" } } } });
  if (!doc) throw new Error(`Not in the vault: ${p}`);
  for (const r of doc.revisions)
    console.log(`  r${String(r.rev).padEnd(4)} ${r.createdAt.toISOString().slice(0, 16).replace("T", " ")}  ${r.source.padEnd(7)} ${String(r.size).padStart(8)}  ${r.sha256.slice(0, 12)}`);
}

async function search(prisma: PrismaClient, term: string) {
  const docs = await prisma.doc.findMany({
    where: { deletedAt: null, kind: "text", text: { contains: term, mode: "insensitive" } },
    select: { path: true, text: true },
    orderBy: { path: "asc" },
  });
  const needle = term.toLowerCase();
  for (const d of docs) {
    const lines = d.text!.split(/\r?\n/);
    const hits = lines.map((l, i) => [i + 1, l] as const).filter(([, l]) => l.toLowerCase().includes(needle));
    console.log(`${C.cyan}${d.path}${C.reset} ${C.dim}(${hits.length})${C.reset}`);
    for (const [n, l] of hits.slice(0, 3)) console.log(`  ${C.dim}${n}:${C.reset} ${l.trim().slice(0, 160)}`);
  }
  console.log(`${C.dim}${docs.length} file(s)${C.reset}`);
}

/** A plain zip of every live file, read from the database - not from disk. */
export async function exportZip(prisma: PrismaClient, out: string): Promise<{ files: number; bytes: number }> {
  const AdmZip = (await import("adm-zip")).default;
  const zip = new AdmZip();
  const blobs = blobStore(prisma);
  let files = 0;
  for (const d of await prisma.doc.findMany({ where: { deletedAt: null }, orderBy: { path: "asc" } })) {
    const bytes = await docBytes(blobs, d);
    if (!bytes || sha256(bytes) !== d.sha256) throw new Error(`${d.path}: the stored copy does not match its hash`);
    zip.addFile(d.path, bytes);
    files++;
  }
  const state = await prisma.appState.findMany();
  for (const s of state) zip.addFile(`_app-state/${s.key}.json`, Buffer.from(JSON.stringify(s.value, null, 2) + "\n"));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  zip.writeZip(out);
  return { files, bytes: fs.statSync(out).size };
}

/* -------------------------------------------------------------------- main */

async function main() {
  const [cmd, arg] = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !(i > 0 && all[i - 1] === "--rev") && !(i > 0 && all[i - 1] === "--out") && !(i > 0 && all[i - 1] === "--source") && !(i > 0 && all[i - 1] === "--root"));
  const prisma = new PrismaClient();
  try {
    switch (cmd) {
      case "status":
        await status(prisma);
        break;
      case "push":
        await push(prisma, has("dry-run"), has("force"), val("source") ?? "push");
        break;
      case "pull":
        await pull(prisma, has("dry-run"), has("force"));
        break;
      case "verify":
        await verify(prisma, has("deep"));
        break;
      case "ls":
        await ls(prisma, arg ?? "");
        break;
      case "get":
        await get(prisma, arg);
        break;
      case "log":
        await log(prisma, arg);
        break;
      case "search":
        await search(prisma, arg);
        break;
      case "export": {
        const out = val("out");
        if (!out) throw new Error("export needs --out <file.zip>");
        const r = await exportZip(prisma, out);
        console.log(`Exported ${r.files} file(s), ${(r.bytes / 1048576).toFixed(1)} MB, to ${out}`);
        break;
      }
      default:
        console.log("Usage: npm run vault -- <status|push|pull|verify|ls|get|log|search|export> - see the top of scripts/vault.ts");
        process.exitCode = cmd ? 1 : 0;
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (isEntry("vault")) {
  main().catch((e) => {
    console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
    process.exit(1);
  });
}
