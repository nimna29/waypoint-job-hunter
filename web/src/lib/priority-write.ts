import type { Job, PrismaClient } from "@prisma/client";
import { formatDay } from "./utils";
import { loadPriority, savePriority } from "./priority-store";
import { PRIORITY_GROUPS, PRIORITY_GROUP_ORDER, priorityLive, type PriorityFile, type PriorityGroup, type PriorityItem } from "./priority";

/**
 * Re-ranking the Apply next list - `npm run priority:set --file` and the MCP
 * server's set_apply_next tool, through one function (moved out of
 * scripts/set-priority.ts on 2026-11-22).
 *
 * - Order matters: it is the order they apply in. Items keep their order
 *   within each group, and the groups are shown CLOSING, BEST_FIT, WORTH_A_TRY.
 * - It REPLACES the list for each side the input mentions and keeps the other
 *   sides untouched, so an IT re-rank never wipes the Other one.
 * - A job already applied to, archived or rejected, or past its closing date,
 *   is refused with a reason rather than written.
 */

export type PriorityInputItem = { job?: string; match?: string; group: PriorityGroup; why: string };
export type PriorityInput = { basis?: string; items: PriorityInputItem[] };

export type PriorityPlan = { next: PriorityFile; written: PriorityItem[]; refused: string[]; kept: PriorityItem[] };

const day = (d: Date | null) => formatDay(d, { day: "numeric", month: "short" });

async function resolveJob(db: PrismaClient, item: PriorityInputItem): Promise<Job> {
  if (item.job) {
    const job = await db.job.findUnique({ where: { id: item.job } });
    if (!job) throw new Error(`No job with id ${item.job}`);
    return job;
  }
  if (!item.match) throw new Error(`An item needs "job" or "match": ${JSON.stringify(item)}`);
  const found = await db.job.findMany({
    where: {
      status: { not: "ARCHIVED" },
      OR: [
        { title: { contains: item.match, mode: "insensitive" } },
        { company: { contains: item.match, mode: "insensitive" } },
      ],
    },
  });
  if (found.length !== 1) {
    throw new Error(
      `"${item.match}" matches ${found.length} jobs` +
        (found.length ? `:\n${found.map((j) => `  ${j.id}  ${j.title} @ ${j.company} [${j.status}]`).join("\n")}` : "") +
        `\nUse "job": "<id>".`,
    );
  }
  return found[0];
}

/** Work out the new list. Throws on input that cannot be written at all. */
export async function planPriority(db: PrismaClient, input: PriorityInput): Promise<PriorityPlan> {
  if (!Array.isArray(input.items) || !input.items.length) throw new Error("The list has no items.");

  const written: PriorityItem[] = [];
  const refused: string[] = [];
  for (const item of input.items) {
    const name = item.job ?? item.match;
    if (!PRIORITY_GROUPS[item.group]) throw new Error(`Unknown group "${item.group}" - use ${PRIORITY_GROUP_ORDER.join(", ")}`);
    if (!item.why?.trim()) throw new Error(`Item ${name} has no "why" - the row shows it, so it is required.`);
    if (/[–—]/.test(item.why)) throw new Error(`En or em dash in the reason for ${name} - use a hyphen.`);
    const job = await resolveJob(db, item);
    if (written.some((w) => w.jobId === job.id)) {
      refused.push(`${job.title} @ ${job.company}: listed twice`);
      continue;
    }
    if (!priorityLive(job)) {
      refused.push(
        `${job.title} @ ${job.company}: ` +
          (job.status === "NEW" || job.status === "IN_PROGRESS" ? `closed ${day(job.closingAt)}` : `status ${job.status}`),
      );
      continue;
    }
    written.push({ jobId: job.id, track: job.track, group: item.group, why: item.why.trim(), title: job.title, company: job.company });
  }

  // Item order within a group, groups in display order - so rank numbers on the
  // board run 1, 2, 3 down the page rather than jumping between sections.
  const sorted = PRIORITY_GROUP_ORDER.flatMap((g) => written.filter((w) => w.group === g));
  const tracks = new Set(sorted.map((w) => w.track));
  const kept = ((await loadPriority(db))?.items ?? []).filter((i) => !tracks.has(i.track));
  return {
    next: { updatedAt: new Date().toISOString(), basis: input.basis, items: [...sorted, ...kept] },
    written: sorted,
    refused,
    kept,
  };
}

export const writePriority = (db: PrismaClient, plan: PriorityPlan) => savePriority(db, plan.next);
