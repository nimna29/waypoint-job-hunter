/**
 * The "Apply next" list - which jobs to send first, in order.
 *
 * Their words, 2026-10-08: "add new filter also into dashboard as your suggested
 * priority, you know even score is little bit lower some are more good to apply
 * soon because of expire and other reason, so when you done a job search and
 * match you can update this list as well."
 *
 * The fit score ranks how well a job suits them; this ranks what to do TODAY. A
 * 6.4 that closes on Friday goes above an 8.2 with no deadline, and a 7.9 that
 * has had 200 applicants in a week goes above a 7.9 that has had ten. Those are
 * judgements a session makes after reading the adverts, so the list is written
 * by a session (`npm run priority:set`) and stored in AppState "priority" - never computed
 * from the job rows, which only know the score.
 *
 * The list is a file rather than columns on Job because it is rewritten whole
 * after every search and has an order across jobs. A schema change would also
 * need their dev server restarted for no gain.
 *
 * This module has no fs import so the table can use the types; the reader is in
 * priority-server.ts.
 */
import type { JobTrack, Status } from "@prisma/client";
import { todayUtc } from "./dates";

export type PriorityGroup = "CLOSING" | "BEST_FIT" | "WORTH_A_TRY";

export type PriorityItem = {
  jobId: string;
  track: JobTrack;
  group: PriorityGroup;
  /** One or two sentences: why it is here and what to watch for. Shown on the row. */
  why: string;
  /** A snapshot so the file reads on its own, and so a dropped job can still be named. */
  title: string;
  company: string;
};

export type PriorityFile = {
  updatedAt: string;
  /** What the list was built from, e.g. "IT sweep 8 Oct + CV-Library". */
  basis?: string;
  /** In order. Rank is the position within its own side. */
  items: PriorityItem[];
};

/** The order the groups are shown in, and what each one means. */
export const PRIORITY_GROUPS: Record<PriorityGroup, { label: string; blurb: string; accent: string; order: number }> = {
  CLOSING: {
    label: "Closing soon",
    blurb: "A stated deadline inside about two weeks - apply in this order",
    accent: "text-red-300",
    order: 0,
  },
  BEST_FIT: {
    label: "Best fit, apply this week",
    blurb: "No deadline, still open, and filling up - send before they close",
    accent: "text-violet-300",
    order: 1,
  },
  WORTH_A_TRY: {
    label: "Worth a try",
    blurb: "A lower score, but close to home, quick to send, or a long shot worth the twenty minutes",
    accent: "text-slate-300",
    order: 2,
  },
};

export const PRIORITY_GROUP_ORDER = (Object.keys(PRIORITY_GROUPS) as PriorityGroup[]).sort(
  (a, b) => PRIORITY_GROUPS[a].order - PRIORITY_GROUPS[b].order,
);

/**
 * Statuses that keep a job on the list. Once they apply, archives or rejects
 * it, it drops off by itself - the list never needs a session to tidy it.
 */
export const PRIORITY_LIVE_STATUSES: Status[] = ["NEW", "IN_PROGRESS"];

/** Still worth showing: not applied or archived, and not past its closing date.
    A job closing today is still on the list until tomorrow. */
export function priorityLive(job: { status: Status; closingAt: Date | null }) {
  return (
    PRIORITY_LIVE_STATUSES.includes(job.status) &&
    (!job.closingAt || job.closingAt >= todayUtc())
  );
}

/** The annotation a table row carries in the Apply next view. */
export type PriorityNote = { rank: number; group: PriorityGroup; why: string };
