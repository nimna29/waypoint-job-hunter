/**
 * Back up the whole database to the Google-Drive-synced folder.
 *
 *   cd web
 *   npm run db:backup                 # take a backup now
 *   npm run db:backup -- --list       # what backups exist
 *   npm run db:backup -- --dry-run    # say what it would do, write nothing
 *
 * WHAT IS IN A BACKUP. Everything: jobs, scores, notes, generated cover letters,
 * search runs, activity history, and the uploaded job-description PDFs - the
 * files live in the database as bytes precisely so that one dump is a complete
 * restore. data/uploads/ is only a convenience copy and is not in git.
 *
 * FORMAT. pg_dump custom format (-Fc), compressed. It restores with pg_restore,
 * supports selective restore, and is the format PostgreSQL itself recommends.
 *
 * VERIFICATION. A backup nobody has read is a rumour. Every dump is checked by
 * asking pg_restore to list its contents before it is kept, and its sha256 is
 * written to the manifest so a restored file can be proved intact.
 *
 * THE HARVEST ARCHIVE is the exception: its two tables are dumped empty, and
 * their data lives in its own harvest-archive-<stamp>.dump (npm run
 * harvest:archive), because 33,000 adverts would more than double every dump.
 *
 * THE VAULT. Since 2026-11-02 every personal file (CVs, letters, profile,
 * research) lives in the database too, so the dump already holds them. Next to
 * each dump goes jobhunter-<stamp>.vault.zip: the same files as plain files,
 * read back OUT of the database (not copied from disk), so they can be opened
 * without Postgres and the export doubles as a proof that the stored copies are
 * whole. The dashboard button runs `vault push` first so the dump is current.
 * --no-export skips the zip.
 *
 * RETENTION. Keeps every backup from the last 14 days, then one per week for 8
 * weeks, then one per month for 12 months. Older ones are deleted so the Drive
 * folder does not grow without limit.
 */
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { spawnSync, spawn } from "child_process";
import { PrismaClient } from "@prisma/client";
import { C, has, val } from "./sources/lib";
import { exportZip } from "./vault";
import { backupDir } from "../src/lib/paths";

/** --dir, else the folder chosen in Settings > Storage & folders (lib/paths.ts). */
const BACKUP_DIR = val("dir") ?? backupDir();
/** The exit code the app reads as "no pg_dump here - write a portable backup instead". */
const NO_PG_TOOLS = 3;
/** The database container from docker-compose.yml - waypoint-db since 2026-11-22; JOBHUNTER_DB_CONTAINER for another. */
const CONTAINER = process.env.JOBHUNTER_DB_CONTAINER || "waypoint-db";
const DB = "jobhunter";
const USER = "jobhunter";
const PREFIX = "jobhunter-";
const EXT = ".dump";
const ZIP = ".vault.zip";

const KEEP_DAILY_DAYS = 14;
const KEEP_WEEKLY_WEEKS = 8;
const KEEP_MONTHLY_MONTHS = 12;

const dryRun = has("dry-run");

type Backup = { file: string; abs: string; at: Date; bytes: number };

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function parseStamp(file: string): Date | null {
  const m = /^jobhunter-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})\.dump$/.exec(file);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
}

function existing(): Backup[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith(PREFIX) && f.endsWith(EXT))
    .map((f) => {
      const at = parseStamp(f);
      const abs = path.join(BACKUP_DIR, f);
      return at ? { file: f, abs, at, bytes: fs.statSync(abs).size } : null;
    })
    .filter((b): b is Backup => b !== null)
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

function containerUp(): boolean {
  // The desktop app runs its own Postgres. A waypoint-db container on the
  // same computer is a DIFFERENT database, and dumping it would back up the
  // wrong data - so the desktop app never takes this route.
  if (process.env.JOBHUNTER_DESKTOP) return false;
  const r = spawnSync("docker", ["inspect", "-f", "{{.State.Running}}", CONTAINER], { encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() === "true";
}

function counts(): Record<string, number> | null {
  const sql =
    `select 'jobs=' || (select count(*) from "Job") || ' attachments=' || (select count(*) from "Attachment") ` +
    `|| ' withBytes=' || (select count(*) from "Attachment" where data is not null) ` +
    `|| ' documents=' || (select count(*) from "Document") || ' activities=' || (select count(*) from "Activity") ` +
    `|| ' vaultFiles=' || (select count(*) from "Doc" where "deletedAt" is null) || ' vaultRevisions=' || (select count(*) from "DocRevision")`;
  const r = spawnSync("docker", ["exec", CONTAINER, "psql", "-U", USER, "-d", DB, "-t", "-A", "-c", sql], { encoding: "utf8" });
  if (r.status !== 0) return null;
  const out: Record<string, number> = {};
  for (const pair of r.stdout.trim().split(" ")) {
    const [k, v] = pair.split("=");
    if (k && v) out[k] = Number(v);
  }
  return out;
}

/** A dump that cannot be listed is not a backup. */
function verify(abs: string): { ok: boolean; entries: number; why?: string } {
  const buf = Buffer.alloc(5);
  const fd = fs.openSync(abs, "r");
  fs.readSync(fd, buf, 0, 5, 0);
  fs.closeSync(fd);
  if (buf.toString("latin1") !== "PGDMP") {
    return { ok: false, entries: 0, why: "file does not start with the PGDMP header" };
  }
  const r = spawnSync("docker", ["exec", "-i", CONTAINER, "pg_restore", "--list"], {
    input: fs.readFileSync(abs),
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) {
    return { ok: false, entries: 0, why: (r.stderr || "pg_restore --list failed").trim().split("\n")[0] };
  }
  const entries = r.stdout.split("\n").filter((l) => l.trim() && !l.startsWith(";")).length;
  return { ok: entries > 0, entries, why: entries > 0 ? undefined : "dump lists no objects" };
}

function prune(all: Backup[]): Backup[] {
  const now = Date.now();
  const day = 86_400_000;
  const keep = new Set<string>();
  const seenWeek = new Set<string>();
  const seenMonth = new Set<string>();

  for (const b of all) {
    const ageDays = (now - b.at.getTime()) / day;
    if (ageDays <= KEEP_DAILY_DAYS) {
      keep.add(b.file);
      continue;
    }
    // Newest first, so the first hit for a week or month is the one kept.
    const weekKey = `${b.at.getFullYear()}-W${Math.floor((b.at.getTime() - new Date(b.at.getFullYear(), 0, 1).getTime()) / (7 * day))}`;
    const monthKey = `${b.at.getFullYear()}-${b.at.getMonth()}`;
    if (ageDays <= KEEP_DAILY_DAYS + KEEP_WEEKLY_WEEKS * 7 && !seenWeek.has(weekKey)) {
      seenWeek.add(weekKey);
      keep.add(b.file);
      continue;
    }
    if (ageDays <= 31 * KEEP_MONTHLY_MONTHS && !seenMonth.has(monthKey)) {
      seenMonth.add(monthKey);
      keep.add(b.file);
      continue;
    }
  }
  return all.filter((b) => !keep.has(b.file));
}

function human(n: number) {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024).toFixed(0)} KB`;
}

function list() {
  const all = existing();
  console.log(`${C.bold}Backups${C.reset} ${C.dim}${BACKUP_DIR}${C.reset}`);
  if (!all.length) {
    console.log(`  ${C.yellow}none yet${C.reset}`);
    return;
  }
  for (const b of all.slice(0, 20)) {
    const ageDays = Math.floor((Date.now() - b.at.getTime()) / 86_400_000);
    console.log(`  ${b.at.toISOString().slice(0, 16).replace("T", " ")}  ${human(b.bytes).padStart(9)}  ${C.dim}${ageDays}d old${C.reset}`);
  }
  const total = all.reduce((n, b) => n + b.bytes, 0);
  console.log(`\n  ${all.length} backups, ${human(total)} total`);
  const newest = all[0];
  const hours = (Date.now() - newest.at.getTime()) / 3_600_000;
  if (hours > 48) {
    console.log(`${C.red}The newest backup is ${Math.floor(hours / 24)} days old. Backups are manual - press "Back up DB" on the dashboard.${C.reset}`);
  }
}

async function main() {
  if (has("list")) {
    list();
    return;
  }

  console.log(`${C.bold}Database backup${C.reset}`);
  console.log(`  target    ${BACKUP_DIR}`);

  if (!containerUp()) {
    console.error(`${C.red}The ${CONTAINER} container is not running, so there is no pg_dump to run.${C.reset}`);
    console.error(`${C.dim}Start it with: docker compose up -d postgres - or use Settings > Backup & restore, which needs no Postgres tools.${C.reset}`);
    process.exitCode = NO_PG_TOOLS;
    return;
  }

  const c = counts();
  if (c) {
    console.log(`  contents  ${c.jobs} jobs, ${c.attachments} files (${c.withBytes} with bytes in the database), ${c.documents} documents, ${c.activities} activities`);
    console.log(`  vault     ${c.vaultFiles ?? 0} personal files, ${c.vaultRevisions ?? 0} revisions`);
    if (c.attachments > c.withBytes) {
      console.log(`${C.yellow}  WARNING: ${c.attachments - c.withBytes} uploaded file(s) have no bytes in the database and will NOT be in this backup.${C.reset}`);
      console.log(`${C.dim}  Fix first with: npm run files:sync -- --push${C.reset}`);
    }
  }

  if (dryRun) {
    console.log(`\n${C.dim}Dry run - nothing written.${C.reset}`);
    list();
    return;
  }

  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  const name = `${PREFIX}${stamp()}${EXT}`;
  const abs = path.join(BACKUP_DIR, name);
  // Write to a .part file first: a half-written dump in the Drive folder that
  // looks like a backup is worse than no backup at all.
  const part = `${abs}.part`;

  console.log(`\n  writing   ${name}`);
  const code = await new Promise<number>((resolve, reject) => {
    const out = fs.createWriteStream(part);
    // The harvest archive's DATA is left out (its tables are still created on
    // restore): it would more than double every dump, and it has its own
    // harvest-archive-<stamp>.dump, written by `npm run harvest:archive`.
    const p = spawn("docker", [
      "exec", CONTAINER, "pg_dump", "-U", USER, "-d", DB, "-Fc", "-Z", "6",
      '--exclude-table-data="HarvestAdvert"', '--exclude-table-data="HarvestFile"',
    ]);
    let err = "";
    let exit: number | null = null;
    let flushed = false;

    // pipe() ends the write stream itself, so the file may well be closed before
    // the process reports its exit. Wait for BOTH, in whichever order they land.
    const done = () => {
      if (exit === null || !flushed) return;
      if (exit !== 0 && err.trim()) console.error(`${C.red}${err.trim()}${C.reset}`);
      resolve(exit);
    };

    p.stdout.pipe(out);
    p.stderr.on("data", (d) => (err += String(d)));
    p.on("error", reject);
    out.on("error", reject);
    out.on("close", () => {
      flushed = true;
      done();
    });
    p.on("close", (c) => {
      exit = c ?? 1;
      done();
    });
  });

  if (code !== 0) {
    fs.rmSync(part, { force: true });
    console.error(`${C.red}pg_dump failed - no backup written.${C.reset}`);
    process.exitCode = 1;
    return;
  }

  const v = verify(part);
  if (!v.ok) {
    fs.rmSync(part, { force: true });
    console.error(`${C.red}The dump failed verification (${v.why}) - discarded rather than kept.${C.reset}`);
    process.exitCode = 1;
    return;
  }

  fs.renameSync(part, abs);
  const bytes = fs.statSync(abs).size;
  const digest = createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
  console.log(`  ${C.green}verified${C.reset}  ${human(bytes)}, ${v.entries} objects listed`);
  console.log(`  sha256    ${digest.slice(0, 32)}...`);

  let vault: { file: string; files: number; bytes: number } | undefined;
  if (!has("no-export")) {
    const zipName = name.replace(EXT, ZIP);
    const prisma = new PrismaClient();
    try {
      const r = await exportZip(prisma, path.join(BACKUP_DIR, zipName));
      vault = { file: zipName, ...r };
      console.log(`  ${C.green}exported${C.reset}  ${zipName} - ${r.files} files, ${human(r.bytes)}, read from the database`);
    } catch (e) {
      console.error(`${C.yellow}  The vault export failed (${e instanceof Error ? e.message : e}). The dump itself is fine.${C.reset}`);
    } finally {
      await prisma.$disconnect();
    }
  }

  // Manifest: one line per backup, so integrity can be checked years later.
  const manifestPath = path.join(BACKUP_DIR, "manifest.jsonl");
  fs.appendFileSync(
    manifestPath,
    JSON.stringify({ at: new Date().toISOString(), file: name, bytes, sha256: digest, objects: v.entries, counts: c, vault }) + "\n",
  );

  const dead = prune(existing());
  for (const d of dead) {
    fs.rmSync(d.abs, { force: true });
    fs.rmSync(d.abs.replace(EXT, ZIP), { force: true });
    console.log(`  ${C.dim}pruned    ${d.file}${C.reset}`);
  }

  console.log("");
  list();
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exitCode = 1;
});
