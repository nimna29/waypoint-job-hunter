import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { createHash } from "crypto";
import { displayZone } from "./dates";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Stable natural key so re-importing the same posting updates instead of duplicating. */
export function dedupeKey(source: string, applyUrl: string) {
  return createHash("sha1")
    .update(`${source.trim().toLowerCase()}::${applyUrl.trim()}`)
    .digest("hex");
}

export function slugify(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** "3 days ago" style, deliberately short for table cells. */
export function relativeDays(date: Date | string | null | undefined) {
  if (!date) return "-";
  const d = typeof date === "string" ? new Date(date) : date;
  const ms = Date.now() - d.getTime();
  const days = Math.floor(ms / 86_400_000);
  if (days < 0) return "future";
  if (days === 0) return "today";
  if (days === 1) return "1d ago";
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return months === 1 ? "1mo ago" : `${months}mo ago`;
}

/**
 * Dates are formatted with an explicit locale AND time zone.
 *
 * Without both, a client component rendered on the server and then hydrated in
 * a browser on another clock produces different strings and React reports a
 * hydration mismatch. The zone is the server's - see displayZone in dates.ts.
 */
const DATE_LOCALE = "en-GB";

export function formatDate(date: Date | string | null | undefined) {
  if (!date) return "-";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString(DATE_LOCALE, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: displayZone(d),
  });
}

/** A stored day (a closing date, a due date): the same day in every time zone. */
export function formatDay(
  date: Date | string | null | undefined,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" },
) {
  if (!date) return "-";
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? "-" : d.toLocaleDateString(DATE_LOCALE, { ...options, timeZone: "UTC" });
}

export function formatDateTime(date: Date | string | null | undefined) {
  if (!date) return "-";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString(DATE_LOCALE, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: displayZone(),
  });
}

export function formatSalary(job: {
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
  salaryPeriod?: string | null;
  salaryRaw?: string | null;
}) {
  const { salaryMin, salaryMax, salaryCurrency, salaryPeriod, salaryRaw } = job;
  if (salaryMin == null && salaryMax == null) return salaryRaw || "-";
  /* Jobs Abroad brings euros and other dollars. An unknown code is printed as
     itself, so NZD 85k never reads as £85k. */
  const SYMBOLS: Record<string, string> = {
    GBP: "£", USD: "$", EUR: "€", NZD: "NZ$", AUD: "A$", CAD: "C$", SGD: "S$", CHF: "CHF ",
  };
  const sym = salaryCurrency ? SYMBOLS[salaryCurrency] ?? `${salaryCurrency} ` : "";
  const fmt = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`);
  const period = salaryPeriod && salaryPeriod !== "year" ? `/${salaryPeriod}` : "";
  if (salaryMin != null && salaryMax != null && salaryMin !== salaryMax) {
    return `${sym}${fmt(salaryMin)}-${sym}${fmt(salaryMax)}${period}`;
  }
  return `${sym}${fmt((salaryMin ?? salaryMax)!)}${period}`;
}

/** Days since posting, used for the freshness filter. */
export function daysSince(date: Date | string | null | undefined): number | null {
  if (!date) return null;
  const d = typeof date === "string" ? new Date(date) : date;
  return Math.floor((Date.now() - d.getTime()) / 86_400_000);
}

export function isFresh(date: Date | string | null | undefined, withinDays: number) {
  if (withinDays <= 0) return true;
  const d = daysSince(date);
  if (d == null) return true; // unknown posting date - don't hide it
  return d <= withinDays;
}

/** Flatten a TipTap JSON doc to plain text for search + Claude to read. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function tiptapToText(doc: any): string {
  if (!doc) return "";
  const out: string[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walk = (node: any) => {
    if (!node) return;
    if (node.type === "text" && node.text) out.push(node.text);
    if (node.type === "image" && node.attrs?.alt) out.push(`[image: ${node.attrs.alt}]`);
    if (Array.isArray(node.content)) node.content.forEach(walk);
    // A toggle's body is walked whether it is open or closed - collapsing a
    // section hides it on screen, it does not remove it from the note, and
    // notesText is what search and the database read back.
    if (["paragraph", "heading", "listItem", "blockquote", "toggleSummary", "toggleBody"].includes(node.type))
      out.push("\n");
  };
  walk(doc);
  return out.join("").replace(/\n{3,}/g, "\n\n").trim();
}
