import { daysLeft } from "./dates";

/**
 * Tidy up - which New jobs to archive in one go (2026-12-26). The request: "select
 * bulk of jobs and move them to archive ... like after 1 month old jobs, also having
 * low matching rate".
 *
 * Only the rules live here, with no server import, so the window can recount as a
 * rule changes. Reading and archiving the jobs is lib/bulk-jobs.ts.
 */
export type TidyJob = {
  id: string;
  title: string;
  company: string;
  fitScore: number | null;
  /** Posted, or found when the advert gave no date - see `posted`. */
  listedAt: string;
  posted: boolean;
  closingAt: string | null;
  /** Why it is never suggested, or null when it can be. */
  keep: KeepReason | null;
};

export type KeepReason = "pinned" | "next" | "work";

export const KEEP_TEXT: Record<KeepReason, string> = {
  pinned: "pinned",
  next: "on your Apply next list",
  work: "with your notes, files or people",
};

/** null switches a rule off. */
export type TidyRules = { olderThan: number | null; below: number | null; closed: boolean; match: "any" | "all" };

export const TIDY_AGES = [
  { days: 14, label: "2 weeks" },
  { days: 21, label: "3 weeks" },
  { days: 30, label: "1 month" },
  { days: 60, label: "2 months" },
  { days: 90, label: "3 months" },
] as const;

export const TIDY_FITS = [5, 5.5, 6, 6.5, 7, 7.5, 8] as const;

const age = (job: TidyJob, now: number) => (now - new Date(job.listedAt).getTime()) / 86_400_000;

/**
 * Why a job matches the rules, in words for its row - empty when it does not.
 * The score is compared as it is shown, to one decimal: a 5.96 reads "6.0" on the
 * board, so it is not "below 6.0". A job with no score is never a low match.
 */
export function tidyReasons(job: TidyJob, rules: TidyRules, now = Date.now()): string[] {
  const tests: (string | null)[] = [];
  if (rules.olderThan !== null) {
    const days = age(job, now);
    tests.push(days > rules.olderThan ? `${job.posted ? "posted" : "added"} ${Math.floor(days)} days ago` : null);
  }
  if (rules.below !== null) {
    tests.push(job.fitScore !== null && Number(job.fitScore.toFixed(1)) < rules.below ? "low match" : null);
  }
  if (rules.closed) {
    const left = daysLeft(job.closingAt, new Date(now));
    tests.push(left !== null && left < 0 ? "closed" : null);
  }
  const hits = tests.filter((t): t is string => t !== null);
  return hits.length && (rules.match === "any" || hits.length === tests.length) ? hits : [];
}
