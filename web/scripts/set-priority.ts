/**
 * Write the "Apply next" list - the dashboard's priority view.
 *
 * Their instruction, 2026-10-08: "when you done a job search and match you can
 * update this list as well." So every search that imports jobs ends by
 * re-ranking this list, and the chat report's "apply first" table and this list
 * say the same thing. The list is stored in the database (AppState "priority");
 * until 2026-11-02 it was data/priority.json in git.
 *
 *   cd web
 *   npm run priority:set                                    # the list as it stands, checked live
 *   npm run priority:set -- --file ../data/inbox/priority-2026-10-08.json --dry-run
 *   npm run priority:set -- --file ../data/inbox/priority-2026-10-08.json
 *
 * The input file:
 *
 *   { "basis": "IT sweep 8 Oct",
 *     "items": [ { "job": "<id>",        "group": "CLOSING",  "why": "Closes 9 Oct. ..." },
 *                { "match": "Acme Ltd",  "group": "BEST_FIT", "why": "..." } ] }
 *
 * - Order matters: it is the order they apply in. Items are kept in file order
 *   within each group, and the groups are shown CLOSING, BEST_FIT, WORTH_A_TRY.
 * - It REPLACES the list for each side the file mentions (IT, OTHER) and keeps
 *   the other side's list untouched, so an IT re-rank never wipes the Other one.
 * - A job they have already applied to, archived or rejected, or whose closing
 *   date has passed, is refused with a warning rather than written - the
 *   dashboard would hide it anyway, and the list should say what it shows.
 *
 * The checks and the merge are src/lib/priority-write.ts (since 2026-11-22),
 * shared with the MCP server's set_apply_next tool. This file reads and prints.
 */
import fs from "fs";
import path from "path";
import { loadPriority } from "../src/lib/priority-store";
import { PrismaClient, type JobTrack } from "@prisma/client";
import { PRIORITY_GROUPS, priorityLive, type PriorityFile } from "../src/lib/priority";
import { planPriority, writePriority, type PriorityInput } from "../src/lib/priority-write";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (name: string) => args.includes(`--${name}`);

/** The list as it stands, from the database (AppState "priority"). */
const readCurrent = () => loadPriority(prisma);

const day = (d: Date | null) =>
  d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "-";

/** Print one side's list against the live database. */
async function show(file: PriorityFile | null) {
  if (!file?.items.length) {
    console.log("No priority list yet. Write one with --file.");
    return;
  }
  const jobs = await prisma.job.findMany({ where: { id: { in: file.items.map((i) => i.jobId) } } });
  const byId = new Map(jobs.map((j) => [j.id, j]));
  console.log(`Apply next - updated ${file.updatedAt}${file.basis ? ` - ${file.basis}` : ""}`);
  for (const track of ["IT", "OTHER", "ABROAD"] as JobTrack[]) {
    const mine = file.items.filter((i) => i.track === track);
    if (!mine.length) continue;
    console.log(`\n${track}`);
    let rank = 0;
    for (const item of mine) {
      const job = byId.get(item.jobId);
      const live = job && priorityLive(job);
      const state = !job
        ? "DELETED"
        : live
          ? ""
          : job.status !== "NEW" && job.status !== "IN_PROGRESS"
            ? job.status
            : `CLOSED ${day(job.closingAt)}`;
      const n = live ? String(++rank).padStart(2) : " -";
      console.log(
        `${n}. [${PRIORITY_GROUPS[item.group].label}] ${item.title} @ ${item.company}` +
          (job?.fitScore != null ? `  fit ${job.fitScore}` : "") +
          (job?.closingAt ? `  closes ${day(job.closingAt)}` : "") +
          (state ? `  <- ${state}, hidden on the board` : ""),
      );
    }
  }
}

async function main() {
  const file = arg("file");
  if (!file) {
    await show(await readCurrent());
    return;
  }

  const input = JSON.parse(fs.readFileSync(path.resolve(file), "utf8")) as PriorityInput;
  const plan = await planPriority(prisma, input);
  const tracks = [...new Set(plan.written.map((w) => w.track))];

  for (const r of plan.refused) console.log(`  refused: ${r}`);
  if (plan.kept.length) console.log(`  kept ${plan.kept.length} ${[...new Set(plan.kept.map((k) => k.track))].join("/")} item(s) untouched`);

  if (flag("dry-run")) {
    console.log("\n--dry-run: nothing written. It would read:\n");
    await show(plan.next);
    return;
  }
  await writePriority(prisma, plan);
  console.log(`\nWrote ${plan.written.length} item(s) for ${tracks.join("/")} -> the database (AppState "priority")\n`);
  await show(plan.next);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
