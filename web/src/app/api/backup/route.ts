import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { backupDir } from "@/lib/paths";
import { plain, runScript } from "@/lib/tasks";
import { EXTENSION, backupToFile, stamp } from "@/lib/backup/transfer";

export const dynamic = "force-dynamic";

/**
 * Manual database backup, triggered from the dashboard.
 *
 * Backups are manual, by decision on 2026-08-26 - the daily scheduled
 * task was removed and this button is the whole mechanism. GET reports what
 * exists; POST takes a new one.
 *
 * POST deliberately syncs attachments to the database FIRST. The rule in
 * CLAUDE.md is that no attachment may exist only on disk - `data/uploads/` is
 * not in git and is not backed up - so pushing disk-only files in before the
 * dump is what makes the dump complete. Backing up without it would quietly
 * produce a backup missing the very files it is supposed to protect.
 *
 * Since 2026-11-02 it also runs `vault push`, which stores every changed CV,
 * letter and profile file as a new revision, for the same reason: the personal
 * folders are leaving git, so the dump is their only backup. A vault conflict
 * (a file changed both on disk and in the database) is reported and left alone;
 * the backup still runs.
 *
 * Then `harvest:archive` reads any new harvest files into HarvestAdvert and,
 * if the archive changed, writes its own harvest-archive dump - its data is
 * left out of the main dump on purpose.
 *
 * Since 2026-11-21 the folder is the user's choice (Settings > Storage &
 * folders), and where there are no Postgres tools to dump with - no Docker
 * container, as in the desktop app - the backup is the app's own portable
 * `.jhbackup` instead (lib/backup/transfer.ts), which needs nothing but the app.
 */

const STALE_HOURS = 48;
/** Portable backups kept by this button. Safety copies taken before an import are never pruned. */
const KEEP_PORTABLE = 14;
/** backup-db.ts exits with this when it has no pg_dump to run. */
const NO_PG_TOOLS = 3;

type Backup = { file: string; at: string; bytes: number };

const PATTERNS = [
  /^jobhunter-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})\.dump$/,
  /^job-hunter-(?:before-import-)?(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(?:-no-harvest)?\.jhbackup$/,
];

async function listBackups(dir = backupDir()): Promise<Backup[]> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out: Backup[] = [];
  for (const file of names) {
    const m = PATTERNS.map((re) => re.exec(file)).find(Boolean);
    if (!m) continue;
    const at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    try {
      const st = await fs.stat(path.join(dir, file));
      out.push({ file, at: at.toISOString(), bytes: st.size });
    } catch {
      /* vanished between readdir and stat */
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

function status(backups: Backup[]) {
  const latest = backups[0] ?? null;
  const ageHours = latest
    ? (Date.now() - new Date(latest.at).getTime()) / 3_600_000
    : null;
  return {
    count: backups.length,
    latest,
    ageHours,
    stale: ageHours == null || ageHours > STALE_HOURS,
    dir: backupDir(),
  };
}

export async function GET() {
  return NextResponse.json(status(await listBackups()));
}

/** The portable backup, for an install with no Postgres tools. */
async function portableBackup() {
  const dir = backupDir();
  const file = path.join(dir, `job-hunter-${stamp()}${EXTENSION}`);
  try {
    const counts = await backupToFile(prisma, file, { includeOptional: true });
    const rows = Object.values(counts).reduce((a, b) => a + b, 0);
    const st = await fs.stat(file);

    // Keep the newest few made by this button; never the safety copies.
    const mine = (await fs.readdir(dir))
      .filter((f) => /^job-hunter-\d{4}-\d{2}-\d{2}-\d{4}\.jhbackup$/.test(f))
      .sort()
      .reverse();
    for (const old of mine.slice(KEEP_PORTABLE)) await fs.rm(path.join(dir, old), { force: true });

    return {
      ok: true,
      output: `No Postgres tools here, so this is a portable backup.\nWrote ${path.basename(file)} - ${rows.toLocaleString("en-GB")} rows, ${(st.size / 1024 ** 2).toFixed(1)} MB, in ${dir}.`,
    };
  } catch (e) {
    return { ok: false, output: e instanceof Error ? e.message : String(e) };
  }
}

export async function POST() {
  const sync = await runScript("attachments-sync", ["--push"]);
  const vault = await runScript("vault", ["push"]);
  // New harvest files into the archive, and its own dump if anything changed.
  const archive = await runScript("harvest-archive", [], 300_000);
  const dump = await runScript("backup-db", [], 300_000);
  const backup = dump.code === NO_PG_TOOLS ? await portableBackup() : dump;
  const after = status(await listBackups());

  return NextResponse.json(
    {
      ok: backup.ok,
      sync: { ok: sync.ok, output: plain(sync.output) },
      vault: { ok: vault.ok, output: plain(vault.output) },
      archive: { ok: archive.ok, output: plain(archive.output) },
      backup: { ok: backup.ok, output: plain(backup.output) },
      ...after,
    },
    { status: backup.ok ? 200 : 500 },
  );
}
