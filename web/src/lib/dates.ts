/**
 * Calendar dates and time zones - 2026-12-26, when the app stopped being UK only.
 *
 * Two different things are stored as a DateTime:
 *
 *  - A DAY: a closing date, a follow-up, an exam. A date field sends
 *    "2027-01-04", which is stored as midnight UTC. Its day is therefore its
 *    UTC day, everywhere. Compared with the computer's own midnight it came out
 *    a day early west of London and a day late east of it (and in London every
 *    summer). todayUtc, endOfTodayUtc and daysLeft compare like with like, and
 *    formatDay in lib/utils.ts prints one.
 *  - A MOMENT: when a job was found, a chat message was sent. It is shown on the
 *    clock of the computer the app runs on - displayZone below.
 */
const DAY = 86_400_000;

const isDay = (d: Date) => d.getTime() % DAY === 0;

/**
 * Today on the app's calendar, as a stored day - compare day columns with this.
 * In the browser that is the server's calendar, for the reason in displayZone.
 */
export function todayUtc(now = new Date()): Date {
  const timeZone = displayZone();
  if (!timeZone) return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return new Date(Date.UTC(n("year"), n("month") - 1, n("day")));
}

/** The last instant of today, so something due today counts as due all day. */
export const endOfTodayUtc = (now = new Date()) => new Date(todayUtc(now).getTime() + DAY - 1);

/** Whole days until a stored day: 0 is today, negative is past, null is no date. */
export function daysLeft(date: Date | string | null | undefined, now = new Date()): number | null {
  if (!date) return null;
  const t = new Date(date).getTime();
  return Number.isNaN(t) ? null : Math.floor(t / DAY) - todayUtc(now).getTime() / DAY;
}

/**
 * The time zone to print a date in. The server and the browser must agree or
 * React reports a hydration mismatch, and in Docker their clocks can differ. So
 * the server's zone wins: the layout writes it on <html data-tz>, and the
 * browser reads it back. A page prerendered at build time carries none, because
 * the build computer's zone means nothing.
 */
export function displayZone(d?: Date): string | undefined {
  if (d && isDay(d)) return "UTC";
  return typeof document === "undefined" ? undefined : document.documentElement.dataset.tz || undefined;
}

export const serverZone = () =>
  process.env.NEXT_PHASE === "phase-production-build" ? undefined : Intl.DateTimeFormat().resolvedOptions().timeZone;
