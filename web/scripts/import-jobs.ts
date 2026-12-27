/**
 * Import job records produced by a Claude Code search run.
 *
 *   cd web
 *   npm run jobs:import -- ../data/inbox/2026-08-21-scotland.json
 *   npm run jobs:import -- ../data/inbox            # every *.json in the folder
 *   npm run jobs:import -- ../data/inbox/x.json --dry-run
 *
 * Upserts on dedupeKey = sha1(source + applyUrl), so re-running a search updates
 * existing rows (new score, new description) instead of creating duplicates.
 * User-owned fields - status, notes, pinned, appliedAt - are never overwritten.
 *
 * The import itself is src/lib/job-import.ts (since 2026-11-22), shared with
 * the Waypoint MCP server's import_jobs tool. This file reads and prints.
 */
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { importJobs, type ImportRow } from "../src/lib/job-import";

const prisma = new PrismaClient();

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const force = args.includes("--force");
const target = args.find((a) => !a.startsWith("--")) ?? "../data/inbox";

const C = {
  reset: "\x1b[0m", dim: "\x1b[2m", red: "\x1b[31m", green: "\x1b[32m",
  yellow: "\x1b[33m", cyan: "\x1b[36m", bold: "\x1b[1m",
};

function filesToRead(t: string): string[] {
  const abs = path.resolve(t);
  if (!fs.existsSync(abs)) {
    console.error(`${C.red}Not found:${C.reset} ${abs}`);
    process.exit(1);
  }
  if (fs.statSync(abs).isDirectory()) {
    return fs
      .readdirSync(abs)
      .filter((f) => f.endsWith(".json"))
      .map((f) => path.join(abs, f))
      .sort();
  }
  return [abs];
}

const COLOUR: Record<ImportRow["action"], string> = {
  created: C.green + "create",
  updated: C.yellow + "update",
  rejected: C.red + "reject",
  "would create": C.green + "would create",
  "would update": C.yellow + "would update",
};

function printRow(r: ImportRow) {
  const side =
    r.track === "OTHER" ? ` ${C.cyan}(Other jobs)${C.reset}` : r.track === "ABROAD" ? ` ${C.cyan}(Jobs Abroad)${C.reset}` : "";
  if (r.action === "rejected") {
    console.log(`  ${COLOUR.rejected}${C.reset} ${r.title} @ ${r.company}`);
    (r.reasons ?? []).forEach((v) => console.log(`         ${C.dim}${v}${C.reset}`));
    return;
  }
  console.log(
    `  ${COLOUR[r.action]}${C.reset} [${(r.fitScore ?? 0).toFixed(1)}] ${r.title} @ ${r.company}` +
      (r.action.startsWith("would") ? side : ""),
  );
}

async function importFile(file: string) {
  console.log(`\n${C.bold}${path.basename(file)}${C.reset}`);
  const result = await importJobs(prisma, JSON.parse(fs.readFileSync(file, "utf8")), { dryRun, force });
  if (!result.ok) {
    console.error(`${C.red}  Schema errors:${C.reset}`);
    for (const e of result.errors) console.error(`    ${e}`);
    return { created: 0, updated: 0, rejected: 0 };
  }
  if (result.searchRun) console.log(`  ${C.dim}search run:${C.reset} ${result.searchRun}`);
  result.rows.forEach(printRow);
  return result.totals;
}

async function main() {
  const files = filesToRead(target);
  if (files.length === 0) {
    console.log("No .json files to import.");
    return;
  }
  if (dryRun) console.log(`${C.cyan}DRY RUN - nothing will be written${C.reset}`);

  const totals = { created: 0, updated: 0, rejected: 0 };
  for (const f of files) {
    const r = await importFile(f);
    totals.created += r.created;
    totals.updated += r.updated;
    totals.rejected += r.rejected;
  }

  console.log(
    `\n${C.bold}Done.${C.reset} ${C.green}${totals.created} created${C.reset}, ` +
      `${C.yellow}${totals.updated} updated${C.reset}, ` +
      `${C.red}${totals.rejected} rejected${C.reset}`,
  );
  if (totals.rejected > 0) {
    console.log(`${C.dim}Rejected rows broke a hard limit (Settings > Profile) or the board structure. Use --force to override.${C.reset}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
