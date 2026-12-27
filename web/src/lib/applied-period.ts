/**
 * The "Applied in" tile - how many applications went out today, in the last
 * three days and in the last seven.
 *
 * Periods are CALENDAR days, not rolling hours: "3 days" is today plus the two
 * days before it, from midnight. An application sent at 23:00 on Friday should
 * still count as Friday's on Monday morning, which a 72-hour window would not
 * guarantee.
 *
 * The date is `Job.appliedAt`, stamped the first time a job moves into any
 * applied status. A job that was created already applied has no date, and is
 * left out rather than guessed at.
 */
export const APPLIED_PERIODS = [
  { days: 1, label: "Today", short: "Today" },
  { days: 3, label: "Last 3 days", short: "3d" },
  { days: 7, label: "Last 7 days", short: "7d" },
] as const;

export type AppliedPeriod = (typeof APPLIED_PERIODS)[number]["days"];

export function isAppliedPeriod(v: unknown): v is AppliedPeriod {
  return APPLIED_PERIODS.some((p) => String(p.days) === String(v));
}

/** Local midnight at the start of the period. */
export function appliedSince(days: AppliedPeriod, now = new Date()): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (days - 1));
  return d;
}
