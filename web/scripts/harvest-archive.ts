/**
 * The harvest archive - every advert any source has returned, in the database.
 *
 * Their decision, 2026-11-02: raw harvests are kept for good, for future research,
 * never expired. data/sources/ keeps the files exactly as they are; this reads
 * them into HarvestAdvert, one row per advert however many daily runs saw it,
 * so a question like "which Scottish employers advertised IT support in
 * October" is one query instead of a walk through 1,200 files.
 *
 *   cd web
 *   npm run harvest:archive                  # read new files in, then back up if anything changed
 *   npm run harvest:archive -- --dry-run     # what would be read, write nothing
 *   npm run harvest:archive -- --status      # what the archive holds
 *   npm run harvest:archive -- --no-backup   # read in, skip the archive dump
 *   npm run harvest:archive -- --backup      # only the dump, if the archive changed (--force: always)
 *   npm run harvest:archive -- --restore [file] [--database <name>]
 *                                            # put an archive dump back (default: the newest)
 *
 * IDEMPOTENT. HarvestFile remembers every file read and its sha256; an unchanged
 * file is skipped, so a rerun costs seconds. A file that was rewritten is read
 * again without counting its adverts as seen twice.
 *
 * MERGING. The same advert seen again keeps its first title and company, takes
 * the longest description any run returned (and the raw record that carried
 * it), widens first/last seen, and counts one more sighting per file.
 *
 * BACKUP. These tables are left out of the daily dump, which they would more
 * than double. Their data goes into <backup folder>/harvest-archive-<stamp>.dump,
 * written only when the archive changed since the last one; the newest three
 * are kept. restore-db.ps1 restores the newest one after the main dump, and its
 * -Test mode checks it.
 */
import fs from "fs";
import path from "path";
import { spawn, spawnSync } from "child_process";
import { createHash } from "crypto";
import { PrismaClient } from "@prisma/client";
import { C, has, val } from "./sources/lib";
import { SOURCES_DIR, backupDir } from "../src/lib/paths";
import { normaliseUrl } from "../src/lib/advert-url";
import { harvestFiles } from "../src/lib/advert-sync";

const SOURCES = SOURCES_DIR;
const BACKUP_DIR = val("dir") ?? backupDir();
/** The database container - see backup-db.ts. */
const CONTAINER = process.env.JOBHUNTER_DB_CONTAINER || "waypoint-db";
const USER = "jobhunter";
const DB = val("database") ?? "jobhunter";
const PREFIX = "harvest-archive-";
const KEEP = 3;

type Advert = {
  key: string;
  source: string;
  sourceJobId: string | null;
  url: string;
  title: string;
  company: string | null;
  location: string | null;
  postedAt: string | null;
  description: string | null;
  descLength: number;
  salaryRaw: string | null;
  employmentType: string | null;
  workMode: string | null;
  closingAt: string | null;
  countryCode: string | null;
  sides: string[];
  raw: unknown;
  seenAt: string;
  file: string;
};

/* ---------------------------------------------------------------- reading */

const str = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\u0000/g, "").trim();
  return s ? s : null;
};

/** Postgres refuses \u0000 in text and jsonb; a few scraped pages carry one. */
function clean<T>(v: T): T {
  return JSON.parse(JSON.stringify(v).replace(/\\u0000/g, "")) as T;
}

function date(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  if (isNaN(d.getTime()) || d.getFullYear() < 2000 || d.getFullYear() > 2100) return null;
  return d.toISOString();
}

/** Several boards put the closing date in the notes, as "CLOSING DATE: 2027-01-04". */
function closing(r: Record<string, unknown>): string | null {
  const noted = Array.isArray(r.notes) ? r.notes.map((n) => /^closing date: (\d{4}-\d{2}-\d{2})/i.exec(String(n))?.[1]).find(Boolean) : null;
  // A stored day: midnight UTC (lib/dates.ts).
  return date(noted ?? (str(r.closingAt) ? date(r.closingAt)?.slice(0, 10) : null));
}

/**
 * The big aggregated sites arrive under several names (an Apify actor, a Brave
 * link, a board's own API) - name them after the site the link points to, and
 * key them on the site's own job id, so one advert is one row however it came.
 */
function canonical(source: string, url: string, id: string | null): { source: string; id: string | null } {
  let host = "";
  let u: URL | null = null;
  try {
    u = new URL(url);
    host = u.hostname;
  } catch {
    /* keep the given source */
  }
  if (/(^|\.)linkedin\./.test(host)) {
    const fromPath = /(\d{8,})/.exec(u!.pathname)?.[1] ?? null;
    return { source: "linkedin", id: id && /^\d+$/.test(id) ? id : fromPath ?? id };
  }
  if (/(^|\.)glassdoor\./.test(host)) return { source: "glassdoor", id: u!.searchParams.get("jl") ?? u!.searchParams.get("jobListingId") ?? id };
  if (/(^|\.)indeed\./.test(host)) return { source: "indeed", id: u!.searchParams.get("jk") ?? id };
  return { source, id };
}

/** The source a file came from, from its own header or its name. */
function fileSource(name: string, head: Record<string, unknown> | null): string {
  const s = str(head?.source);
  if (s) return s.toLowerCase();
  const base = path.basename(name);
  if (/linkedin/i.test(base)) return "linkedin";
  if (/cvlib|cv-library/i.test(name)) return "cv-library";
  return base.split(/[-_.]/).filter(Boolean)[0]?.toLowerCase() ?? "unknown";
}

/**
 * One harvested record -> an advert, or null if it is not an advert at all
 * (alumni lists and company sweeps live in the same folder).
 */
function toAdvert(r: Record<string, unknown>, src: string, side: string | null, seenAt: string, file: string): Advert | null {
  const title = str(r.title ?? r.jobTitle ?? r.position ?? r.name_of_job);
  const link = str(r.applyUrl ?? r.jobUrl ?? r.url ?? r.link ?? r.jobLink);
  if (!title || !link || !/^https?:\/\//i.test(link)) return null;
  // LinkedIn's applyUrl is often the employer's form; its jobUrl is the advert.
  const url = normaliseUrl(str(r.jobUrl) ?? link);

  const site = canonical((str(r.source ?? r.src) ?? src).toLowerCase(), url, str(r.sourceJobId ?? r.jobId ?? r.sourceId ?? r.id));
  const source = site.source;
  const sourceJobId = site.id;

  const descs = [r.description, r.jobDescription, r.fullDesc, r.text, r.descriptionText]
    .map(str)
    .filter((d): d is string => !!d);
  const description = descs.sort((a, b) => b.length - a.length)[0] ?? null;

  // IT is the default side: only Other-side runs say so, in the header or the name.
  const s = (str(r.track) ?? side ?? "").toUpperCase();
  const sides = [s === "IT" || s === "OTHER" ? s : /(^|[-_/])other[-_]/i.test(file) ? "OTHER" : "IT"];

  return {
    key: sourceJobId ? `${source}:${sourceJobId}` : `url:${url}`,
    source,
    sourceJobId,
    url,
    title,
    company: str(r.company ?? r.companyName ?? r.employer),
    location: str(r.location ?? r.loc),
    postedAt: date(r.postedAt ?? r.publishedAt ?? r.posted ?? r.datePosted),
    description,
    descLength: description?.length ?? 0,
    salaryRaw: str(r.salaryRaw ?? r.salaryInfo ?? r.salary),
    employmentType: str(r.employmentType ?? r.contractType),
    workMode: str(r.workMode ?? r.workType),
    closingAt: closing(r),
    countryCode: /^[a-z]{2}$/i.exec(str(r.countryCode) ?? "")?.[0].toUpperCase() ?? null,
    sides,
    raw: clean(r),
    seenAt,
    file,
  };
}

function readFile(name: string): { adverts: Advert[]; records: number; ranAt: string | null; sha: string } {
  const bytes = fs.readFileSync(path.join(SOURCES, name));
  const sha = createHash("sha256").update(bytes).digest("hex");
  let json: unknown;
  try {
    json = JSON.parse(bytes.toString("utf8"));
  } catch {
    return { adverts: [], records: 0, ranAt: null, sha };
  }
  const head = !Array.isArray(json) && json && typeof json === "object" ? (json as Record<string, unknown>) : null;
  const list = Array.isArray(json)
    ? json
    : head && Array.isArray(head.candidates)
      ? head.candidates
      : head
        ? (Object.values(head).find((v) => Array.isArray(v) && v.length && typeof v[0] === "object") as unknown[] | undefined) ?? []
        : [];
  const ranAt = date(head?.ranAt) ?? fs.statSync(path.join(SOURCES, name)).mtime.toISOString();
  const src = fileSource(name, head);
  const side = str(head?.side);

  // One sighting per advert per file: a file that lists an advert twice
  // (two queries found it) still saw it once.
  const byKey = new Map<string, Advert>();
  for (const r of list) {
    if (!r || typeof r !== "object") continue;
    const a = toAdvert(r as Record<string, unknown>, src, side, ranAt, name);
    if (!a) continue;
    const prev = byKey.get(a.key);
    if (!prev || a.descLength > prev.descLength) byKey.set(a.key, prev ? { ...a, sides: [...new Set([...prev.sides, ...a.sides])] } : a);
  }
  return { adverts: [...byKey.values()], records: list.length, ranAt, sha };
}

/* ---------------------------------------------------------------- writing */

// The columns hold UTC. "at time zone 'utc'" says so whatever zone the database
// itself runs in: the desktop app's Postgres takes the computer's own.
const UPSERT = `
insert into "HarvestAdvert" as h
  ("key","source","sourceJobId","url","title","company","location","postedAt","description","descLength",
   "salaryRaw","employmentType","workMode","closingAt","countryCode","sides","raw",
   "firstSeenAt","lastSeenAt","seenCount","firstFile","lastFile","updatedAt")
select x."key", x."source", x."sourceJobId", x."url", x."title", x."company", x."location", x."postedAt"::timestamptz at time zone 'utc',
       x."description", x."descLength", x."salaryRaw", x."employmentType", x."workMode",
       x."closingAt"::timestamptz at time zone 'utc', x."countryCode",
       coalesce(array(select jsonb_array_elements_text(x."sides")), '{}'), x."raw",
       x."seenAt"::timestamptz at time zone 'utc', x."seenAt"::timestamptz at time zone 'utc', 1, x."file", x."file", now() at time zone 'utc'
from jsonb_to_recordset($1::jsonb) as x(
  "key" text, "source" text, "sourceJobId" text, "url" text, "title" text, "company" text, "location" text,
  "postedAt" text, "description" text, "descLength" int, "salaryRaw" text, "employmentType" text, "workMode" text,
  "closingAt" text, "countryCode" text, "sides" jsonb, "raw" jsonb, "seenAt" text, "file" text)
on conflict ("key") do update set
  "company"        = coalesce(h."company", excluded."company"),
  "location"       = coalesce(h."location", excluded."location"),
  "postedAt"       = coalesce(h."postedAt", excluded."postedAt"),
  "salaryRaw"      = coalesce(h."salaryRaw", excluded."salaryRaw"),
  "employmentType" = coalesce(h."employmentType", excluded."employmentType"),
  "workMode"       = coalesce(h."workMode", excluded."workMode"),
  "closingAt"      = coalesce(excluded."closingAt", h."closingAt"),
  "countryCode"    = coalesce(h."countryCode", excluded."countryCode"),
  "description"    = case when excluded."descLength" > h."descLength" then excluded."description" else h."description" end,
  "raw"            = case when excluded."descLength" > h."descLength" then excluded."raw" else h."raw" end,
  "descLength"     = greatest(h."descLength", excluded."descLength"),
  "sides"          = array(select distinct unnest(h."sides" || excluded."sides") order by 1),
  "firstFile"      = case when excluded."firstSeenAt" < h."firstSeenAt" then excluded."firstFile" else h."firstFile" end,
  "lastFile"       = case when excluded."lastSeenAt" > h."lastSeenAt" then excluded."lastFile" else h."lastFile" end,
  "firstSeenAt"    = least(h."firstSeenAt", excluded."firstSeenAt"),
  "lastSeenAt"     = greatest(h."lastSeenAt", excluded."lastSeenAt"),
  "seenCount"      = h."seenCount" + $2::int,
  "updatedAt"      = now() at time zone 'utc'`;

async function importFiles(prisma: PrismaClient, dryRun: boolean) {
  const known = new Map((await prisma.harvestFile.findMany()).map((f) => [f.name, f.sha256] as const));
  const files = harvestFiles();
  let read = 0;
  let skipped = 0;
  let adverts = 0;
  let records = 0;
  const started = Date.now();
  for (const name of files) {
    const sha = createHash("sha256").update(fs.readFileSync(path.join(SOURCES, name))).digest("hex");
    if (known.get(name) === sha) {
      skipped++;
      continue;
    }
    const f = readFile(name);
    read++;
    records += f.records;
    adverts += f.adverts.length;
    if (dryRun) {
      if (f.adverts.length) console.log(`  would read  ${name}  ${C.dim}${f.adverts.length} advert(s)${C.reset}`);
      continue;
    }
    const rewritten = known.has(name); // already counted once - do not count its sightings again
    for (let i = 0; i < f.adverts.length; i += 500) {
      await prisma.$executeRawUnsafe(UPSERT, JSON.stringify(f.adverts.slice(i, i + 500)), rewritten ? 0 : 1);
    }
    await prisma.harvestFile.upsert({
      where: { name },
      create: { name, sha256: f.sha, ranAt: f.ranAt ? new Date(f.ranAt) : null, records: f.records, adverts: f.adverts.length },
      update: { sha256: f.sha, ranAt: f.ranAt ? new Date(f.ranAt) : null, records: f.records, adverts: f.adverts.length, importedAt: new Date() },
    });
    if (read % 100 === 0) console.log(`  ${C.dim}${read} files read...${C.reset}`);
  }
  const secs = ((Date.now() - started) / 1000).toFixed(0);
  console.log(
    `\n${C.bold}${dryRun ? "Would read" : "Read"} ${read} file(s)${C.reset} (${records} records, ${adverts} adverts) - ${skipped} unchanged, skipped${dryRun ? "" : ` - ${secs}s`}`,
  );
  return read;
}

async function status(prisma: PrismaClient) {
  const [n, files, bySource, sides, range] = await Promise.all([
    prisma.harvestAdvert.count(),
    prisma.harvestFile.count(),
    prisma.harvestAdvert.groupBy({ by: ["source"], _count: true, orderBy: { _count: { source: "desc" } } }),
    prisma.$queryRaw<{ side: string; n: bigint }[]>`select unnest(sides) as side, count(*) as n from "HarvestAdvert" group by 1`,
    prisma.harvestAdvert.aggregate({ _min: { firstSeenAt: true }, _max: { lastSeenAt: true } }),
  ]);
  const withDesc = await prisma.harvestAdvert.count({ where: { descLength: { gt: 200 } } });
  const disk = harvestFiles().length;
  console.log(`${C.bold}Harvest archive${C.reset}`);
  console.log(`  adverts          ${n}  (${withDesc} with a real description)`);
  console.log(`  files read       ${files} of ${disk} on disk${files < disk ? `  ${C.yellow}- run npm run harvest:archive${C.reset}` : ""}`);
  console.log(`  seen between     ${range._min.firstSeenAt?.toISOString().slice(0, 10) ?? "-"} and ${range._max.lastSeenAt?.toISOString().slice(0, 10) ?? "-"}`);
  console.log(`  sides            ${sides.map((s) => `${s.side} ${s.n}`).join(", ") || "-"}`);
  console.log(`  by source        ${bySource.slice(0, 12).map((s) => `${s.source} ${s._count}`).join(", ")}`);
  const last = lastBackup();
  console.log(`  last archive dump ${last ? `${last.file} (${last.adverts} adverts)` : `${C.yellow}none yet${C.reset}`}`);
}

/* ----------------------------------------------------------------- backup */

type ArchiveManifest = { at: string; file: string; bytes: number; sha256: string; adverts: number; files: number; fingerprint: string };

const MANIFEST = () => path.join(BACKUP_DIR, "harvest-archive-manifest.jsonl");

function lastBackup(): ArchiveManifest | null {
  try {
    const lines = fs.readFileSync(MANIFEST(), "utf8").trim().split("\n").filter(Boolean);
    const last = JSON.parse(lines[lines.length - 1]) as ArchiveManifest;
    return fs.existsSync(path.join(BACKUP_DIR, last.file)) ? last : null;
  } catch {
    return null;
  }
}

async function fingerprint(prisma: PrismaClient) {
  const r = await prisma.$queryRaw<{ adverts: bigint; files: bigint; fp: string }[]>`
    select (select count(*) from "HarvestAdvert") as adverts, (select count(*) from "HarvestFile") as files,
           (select coalesce(max("updatedAt")::text, '') from "HarvestAdvert") || '|' ||
           (select coalesce(max("importedAt")::text, '') from "HarvestFile") as fp`;
  return { adverts: Number(r[0].adverts), files: Number(r[0].files), fp: `${r[0].adverts}|${r[0].files}|${r[0].fp}` };
}

const stamp = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

async function backup(prisma: PrismaClient, force: boolean) {
  const now = await fingerprint(prisma);
  const last = lastBackup();
  if (!force && last?.fingerprint === now.fp) {
    console.log(`${C.dim}Archive unchanged since ${last.file} - no new archive dump.${C.reset}`);
    return;
  }
  if (now.adverts === 0) {
    console.log(`${C.yellow}The archive is empty - nothing to back up.${C.reset}`);
    return;
  }
  // No Docker container means no pg_dump - the desktop app. Its portable
  // backup (Back up DB, or Settings > Backup & restore) carries the archive.
  // JOBHUNTER_DESKTOP: the app's own Postgres - a container here is another database.
  const up = process.env.JOBHUNTER_DESKTOP
    ? null
    : spawnSync("docker", ["inspect", "-f", "{{.State.Running}}", CONTAINER], { encoding: "utf8" });
  if (!up || up.status !== 0 || up.stdout.trim() !== "true") {
    console.log(`${C.dim}No pg_dump here (${CONTAINER} is not running) - the archive is not dumped on its own; the app's portable backup includes it.${C.reset}`);
    return;
  }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const name = `${PREFIX}${stamp()}.dump`;
  const abs = path.join(BACKUP_DIR, name);
  const part = `${abs}.part`;
  const code = await new Promise<number>((resolve, reject) => {
    const out = fs.createWriteStream(part);
    const p = spawn("docker", [
      "exec", CONTAINER, "pg_dump", "-U", USER, "-d", DB, "-Fc", "-Z", "6", "--data-only",
      "-t", '"HarvestAdvert"', "-t", '"HarvestFile"',
    ]);
    let err = "";
    let exit: number | null = null;
    let flushed = false;
    const done = () => {
      if (exit === null || !flushed) return;
      if (exit !== 0) console.error(`${C.red}${err.trim()}${C.reset}`);
      resolve(exit);
    };
    p.stdout.pipe(out);
    p.stderr.on("data", (d) => (err += String(d)));
    p.on("error", reject);
    out.on("close", () => ((flushed = true), done()));
    p.on("close", (c) => ((exit = c ?? 1), done()));
  });
  if (code !== 0) {
    fs.rmSync(part, { force: true });
    throw new Error("pg_dump of the archive failed - no archive dump written");
  }
  const list = spawnSync("docker", ["exec", "-i", CONTAINER, "pg_restore", "--list"], {
    input: fs.readFileSync(part),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (list.status !== 0 || !/HarvestAdvert/.test(list.stdout)) {
    fs.rmSync(part, { force: true });
    throw new Error("The archive dump failed verification - discarded");
  }
  fs.renameSync(part, abs);
  const bytes = fs.statSync(abs).size;
  const sha256 = createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
  const entry: ArchiveManifest = { at: new Date().toISOString(), file: name, bytes, sha256, adverts: now.adverts, files: now.files, fingerprint: now.fp };
  fs.appendFileSync(MANIFEST(), JSON.stringify(entry) + "\n");
  console.log(`  ${C.green}archive dump${C.reset}  ${name} - ${now.adverts} adverts, ${(bytes / 1048576).toFixed(1)} MB`);

  const all = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith(PREFIX) && f.endsWith(".dump")).sort().reverse();
  for (const old of all.slice(KEEP)) {
    fs.rmSync(path.join(BACKUP_DIR, old), { force: true });
    console.log(`  ${C.dim}pruned        ${old}${C.reset}`);
  }
}

/** Put an archive dump back: empty the two tables, then load the dump's data. */
function restore(file: string | undefined) {
  const name =
    file ??
    fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith(PREFIX) && f.endsWith(".dump")).sort().reverse()[0];
  if (!name) throw new Error(`No ${PREFIX}*.dump in ${BACKUP_DIR}`);
  const abs = path.isAbsolute(name) ? name : path.join(BACKUP_DIR, name);
  console.log(`Restoring ${path.basename(abs)} into database '${DB}'...`);
  const inside = "/tmp/harvest-archive-restore.dump";
  const run = (args: string[], input?: string) => {
    const r = spawnSync("docker", args, { encoding: "utf8", input });
    if (r.status !== 0) throw new Error((r.stderr || r.stdout || "docker failed").trim());
    return r.stdout;
  };
  run(["cp", abs, `${CONTAINER}:${inside}`]);
  try {
    run(["exec", "-i", CONTAINER, "psql", "-U", USER, "-d", DB, "-v", "ON_ERROR_STOP=1", "-f", "-"], `truncate "HarvestAdvert", "HarvestFile";`);
    run(["exec", CONTAINER, "pg_restore", "-U", USER, "-d", DB, "--data-only", "--no-owner", "--exit-on-error", inside]);
  } finally {
    spawnSync("docker", ["exec", CONTAINER, "rm", "-f", inside]);
  }
  const counts = run(
    ["exec", "-i", CONTAINER, "psql", "-U", USER, "-d", DB, "-t", "-A", "-f", "-"],
    `select (select count(*) from "HarvestAdvert") || ' ' || (select count(*) from "HarvestFile");`,
  ).trim();
  const [adverts, files] = counts.split(" ").map(Number);
  const m = fs.existsSync(MANIFEST())
    ? fs.readFileSync(MANIFEST(), "utf8").trim().split("\n").map((l) => JSON.parse(l) as ArchiveManifest).find((e) => e.file === path.basename(abs))
    : undefined;
  const ok = !m || (m.adverts === adverts && m.files === files);
  console.log(`Restored: harvestAdverts=${adverts} harvestFiles=${files}${m ? ` (expected ${m.adverts} / ${m.files})` : ""}`);
  if (!ok) throw new Error("The restored archive does not match what was recorded when it was dumped");
  console.log(`${C.green}Archive restore OK.${C.reset}`);
}

/* ------------------------------------------------------------------- main */

async function main() {
  if (has("restore")) {
    const i = process.argv.indexOf("--restore");
    const next = process.argv[i + 1];
    restore(next && !next.startsWith("--") ? next : undefined);
    return;
  }
  const prisma = new PrismaClient();
  try {
    if (has("status")) return await status(prisma);
    if (has("backup")) return await backup(prisma, has("force"));
    await importFiles(prisma, has("dry-run"));
    if (!has("dry-run") && !has("no-backup")) await backup(prisma, false);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
