/**
 * Keep uploaded files and the database in step, in both directions.
 *
 *   cd web
 *   npm run files:sync            # report only - what is where
 *   npm run files:sync -- --push  # disk -> database (backfill missing bytes)
 *   npm run files:sync -- --pull  # database -> disk (rebuild data/uploads)
 *
 * Why this exists: data/uploads/ is not in git and never was, so a deleted
 * working copy used to mean job-description PDFs gone for good. The bytes now
 * live in the database, which is what gets backed up - `--push` moves the
 * historical files in, and `--pull` puts them all back on disk after a restore.
 *
 * Every file is checksummed, so "the backup restored" and "the backup restored
 * intact" are two different, separately verified claims.
 */
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { PrismaClient } from "@prisma/client";
import { C, has } from "./sources/lib";
import { DATA_ROOT, UPLOAD_ROOT } from "../src/lib/paths";

const prisma = new PrismaClient();
const REPO_ROOT = DATA_ROOT;

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function main() {
  const push = has("push");
  const pull = has("pull");

  const rows = await prisma.attachment.findMany({
    select: { id: true, filename: true, path: true, size: true, sha256: true, data: true },
    orderBy: { createdAt: "asc" },
  });

  console.log(`${C.bold}Attachment sync${C.reset} ${C.dim}(database <-> data/uploads)${C.reset}`);
  console.log(`  attachments  ${rows.length}`);
  console.log(`  mode         ${push ? "push disk -> database" : pull ? "pull database -> disk" : "report only"}\n`);

  let inDb = 0, onDisk = 0, pushed = 0, pulled = 0, mismatched = 0, missing = 0;

  for (const a of rows) {
    // The path comes from the database, which can come from an imported
    // .jhbackup: never read or write outside data/uploads (security review,
    // 2026-11-21 - before it, "../../x" was written wherever it pointed).
    const abs = path.resolve(REPO_ROOT, a.path);
    if (!abs.startsWith(path.resolve(UPLOAD_ROOT) + path.sep)) {
      console.log(`  ${C.red}skipped${C.reset}  ${a.filename} - its path is outside data/uploads: ${JSON.stringify(a.path)}`);
      missing++;
      continue;
    }
    const diskBuf = fs.existsSync(abs) ? fs.readFileSync(abs) : null;
    const dbBuf = a.data ? Buffer.from(a.data) : null;
    if (dbBuf) inDb++;
    if (diskBuf) onDisk++;

    const label = a.filename.slice(0, 44).padEnd(44);

    if (!dbBuf && diskBuf && push) {
      await prisma.attachment.update({
        where: { id: a.id },
        data: { data: diskBuf, sha256: sha(diskBuf), size: diskBuf.length },
      });
      pushed++;
      console.log(`  ${C.green}pushed${C.reset}   ${label} ${(diskBuf.length / 1024).toFixed(0)} KB -> database`);
      continue;
    }

    if (dbBuf && !diskBuf && pull) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, dbBuf);
      pulled++;
      console.log(`  ${C.green}pulled${C.reset}   ${label} ${(dbBuf.length / 1024).toFixed(0)} KB -> ${a.path}`);
      continue;
    }

    if (dbBuf && diskBuf) {
      // Both copies exist: prove they are the same file, do not assume it.
      if (sha(dbBuf) !== sha(diskBuf)) {
        mismatched++;
        console.log(`  ${C.red}DIFFERS${C.reset}  ${label} database and disk copies do not match`);
      }
      continue;
    }

    if (!dbBuf && !diskBuf) {
      missing++;
      console.log(`  ${C.red}MISSING${C.reset}  ${label} not in the database and not on disk`);
    } else if (!dbBuf) {
      console.log(`  ${C.yellow}disk only${C.reset} ${label} ${C.dim}run with --push${C.reset}`);
    } else {
      console.log(`  ${C.yellow}db only${C.reset}   ${label} ${C.dim}run with --pull${C.reset}`);
    }
  }

  /*
   * Orphans: files under data/uploads/ that no Attachment row points at.
   *
   * The checks above only walk the database and ask whether each row has its
   * file. Nothing walked the other way, so 77 files left behind by repeated
   * test uploads sat there while this script cheerfully reported "19/19 in the
   * database, 19/19 on disk". Both numbers were true and the folder was still
   * four fifths rubbish.
   */
  const tracked = new Set(rows.map((r) => path.resolve(REPO_ROOT, r.path)));
  const uploadRoot = UPLOAD_ROOT;
  const orphans: string[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (!tracked.has(abs)) orphans.push(abs);
    }
  };
  walk(uploadRoot);

  if (orphans.length) {
    const bytes = orphans.reduce((n, f) => {
      try { return n + fs.statSync(f).size; } catch { return n; }
    }, 0);
    console.log(
      `
${C.yellow}${orphans.length} orphaned file(s)${C.reset} under data/uploads/ ` +
        `(${(bytes / 1024 / 1024).toFixed(1)} MB) belong to no attachment.`,
    );
    for (const f of orphans.slice(0, 5)) {
      console.log(`  ${C.dim}${path.relative(REPO_ROOT, f)}${C.reset}`);
    }
    if (orphans.length > 5) console.log(`  ${C.dim}...and ${orphans.length - 5} more${C.reset}`);
    if (has("prune")) {
      for (const f of orphans) { try { fs.unlinkSync(f); } catch { /* already gone */ } }
      console.log(`${C.green}Deleted ${orphans.length} orphaned file(s).${C.reset}`);
    } else {
      console.log(`${C.dim}Remove them with: npm run files:sync -- --prune${C.reset}`);
    }
  }

  console.log(`\n${C.bold}Done.${C.reset} ${inDb + pushed}/${rows.length} in the database, ${onDisk + pulled}/${rows.length} on disk` +
    (pushed ? `, ${pushed} pushed` : "") + (pulled ? `, ${pulled} pulled` : ""));
  if (mismatched) console.log(`${C.red}${mismatched} file(s) differ between database and disk - investigate before backing up.${C.reset}`);
  if (missing) console.log(`${C.red}${missing} file(s) have no copy anywhere. Re-upload them.${C.reset}`);
  if (!push && !pull && inDb < rows.length) {
    console.log(`${C.yellow}${rows.length - inDb} file(s) are not in the database yet, so the backup would not contain them.${C.reset}`);
    console.log(`${C.dim}Fix with: npm run files:sync -- --push${C.reset}`);
  }
}

main()
  .catch((e) => {
    console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
