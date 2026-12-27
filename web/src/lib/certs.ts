import type { CertLevel, CertPhase, CertStatus, CertTrack } from "@prisma/client";

/**
 * The certification plan - labels, palette, and the two rules that decide the
 * order of the page.
 *
 * Its equivalents are `constants.ts` for the board and `contacts.ts` for the
 * network. Separate, because this pipeline is not a funnel: nothing here is
 * won or lost, and a certificate that sits at SHORTLIST for a year has not
 * gone stale. What matters instead is sequence - what to do now, what to do
 * when something is paying, and what is two years away.
 *
 * The two rules, set 18 September 2026:
 *   1. Free first - a free route before a paid exam.
 *   2. Current jobs before future ones - what helps the applications going out
 *      now, then the future-ready certificates (cyber, AI).
 */

export const PHASE_META: Record<
  CertPhase,
  { label: string; blurb: string; chip: string; dot: string; order: number }
> = {
  NOW: {
    label: "Now",
    blurb: "While the job hunt is on. Cheap or free, quick, and aimed at the jobs you are applying for this month.",
    chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    dot: "bg-emerald-400",
    order: 0,
  },
  NEXT: {
    label: "Next",
    blurb: "Six to eighteen months, once something is paying. Heavier, and worth more.",
    chip: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
    dot: "bg-sky-400",
    order: 1,
  },
  LATER: {
    label: "Later",
    blurb: "Only if an advert asks for it by name. Listed so the decision is made once.",
    chip: "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25",
    dot: "bg-zinc-500",
    order: 2,
  },
  FUTURE: {
    label: "The cyber destination",
    blurb:
      "Two years out - the longer plan. Most of these are employer funded, and none of them are bought on a credit card.",
    chip: "bg-violet-500/15 text-violet-300 ring-violet-500/30",
    dot: "bg-violet-400",
    order: 3,
  },
};

export const PHASE_ORDER: CertPhase[] = (Object.keys(PHASE_META) as CertPhase[]).sort(
  (a, b) => PHASE_META[a].order - PHASE_META[b].order,
);

export const TRACK_META: Record<
  CertTrack,
  { label: string; short: string; chip: string; blurb: string; order: number }
> = {
  FREE: {
    label: "Free first",
    short: "Free",
    chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    blurb: "Costs nothing. Two of these are worth CV space; the rest are preparation, and the cards say which is which.",
    order: 0,
  },
  IT_SUPPORT: {
    label: "IT and service desk",
    short: "IT",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    blurb: "The jobs that pay while the cyber route opens. With no support role behind you yet, these stand in for one.",
    order: 1,
  },
  SOFTWARE_CLOUD: {
    label: "Software and cloud",
    short: "Dev",
    chip: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
    blurb: "Supporting evidence for the developer applications. A developer is hired on code first.",
    order: 2,
  },
  AI_DATA: {
    label: "AI and data",
    short: "AI",
    chip: "bg-fuchsia-500/15 text-fuchsia-300 ring-fuchsia-500/30",
    blurb: "Rarely named on adverts and still worth doing - for the syllabus, and to make the projects defensible.",
    order: 3,
  },
  CYBER: {
    label: "Cyber security",
    short: "Cyber",
    chip: "bg-violet-500/15 text-violet-300 ring-violet-500/30",
    blurb: "The destination. Build it up over two years while an IT or development job pays for it.",
    order: 4,
  },
  OTHER: {
    label: "Other",
    short: "Other",
    chip: "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25",
    blurb: "",
    order: 5,
  },
};

export const TRACK_ORDER: CertTrack[] = (Object.keys(TRACK_META) as CertTrack[]).sort(
  (a, b) => TRACK_META[a].order - TRACK_META[b].order,
);

export const STATUS_META: Record<
  CertStatus,
  { label: string; chip: string; dot: string; order: number; done: boolean }
> = {
  SHORTLIST: {
    label: "Shortlisted",
    chip: "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25",
    dot: "bg-zinc-500",
    order: 0,
    done: false,
  },
  PLANNED: {
    label: "Planned",
    chip: "bg-slate-500/15 text-slate-300 ring-slate-500/30",
    dot: "bg-slate-400",
    order: 1,
    done: false,
  },
  STUDYING: {
    label: "Studying",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    dot: "bg-amber-400",
    order: 2,
    done: false,
  },
  BOOKED: {
    label: "Exam booked",
    chip: "bg-pink-500/15 text-pink-300 ring-pink-500/30",
    dot: "bg-pink-400",
    order: 3,
    done: false,
  },
  PASSED: {
    label: "Passed",
    chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    dot: "bg-emerald-400",
    order: 4,
    done: true,
  },
  HELD: {
    label: "Already held",
    chip: "bg-teal-500/15 text-teal-300 ring-teal-500/30",
    dot: "bg-teal-400",
    order: 5,
    done: true,
  },
  DROPPED: {
    label: "Decided against",
    chip: "bg-neutral-600/15 text-neutral-500 ring-neutral-600/30",
    dot: "bg-neutral-600",
    order: 6,
    done: false,
  },
};

export const STATUS_ORDER: CertStatus[] = (Object.keys(STATUS_META) as CertStatus[]).sort(
  (a, b) => STATUS_META[a].order - STATUS_META[b].order,
);

/** Statuses that mean work is under way. Drives the tile on the list page. */
export const ACTIVE_STATUSES: CertStatus[] = ["PLANNED", "STUDYING", "BOOKED"];

export const LEVEL_LABEL: Record<CertLevel, string> = {
  FOUNDATION: "Foundation",
  ASSOCIATE: "Associate",
  PROFESSIONAL: "Professional",
  EXPERT: "Expert",
};

/* ------------------------------------------------------------------ money */

/**
 * Price, written the way they asked to read it.
 *
 * Free is spelled out rather than shown as a zero, because "free first" is the
 * rule and a 0 in a column of prices is easy to skim past. An unknown price is
 * never rendered as free - it says so.
 */
export function priceLabel(costGbp: number | null | undefined) {
  if (costGbp === 0) return "Free";
  if (costGbp === null || costGbp === undefined) return "Price not checked";
  return `£${costGbp.toLocaleString("en-GB")}`;
}

/**
 * Free outright. Nothing else counts.
 *
 * This was briefly written as "free, or has a `freeRoute`", which was wrong in
 * the way that matters: the Microsoft Virtual Training Days give **50% off**,
 * not a free exam - the 100% vouchers ended years ago, and it was checked
 * against Microsoft on 18 September 2026. Counting a half-price exam as free
 * would have put four paid exams under a tile labelled Free, which is exactly
 * the sort of number they would plan a month around.
 */
export function isFree(c: { costGbp: number | null }) {
  return c.costGbp === 0;
}

/** There is a legitimate way to pay less: a training day, financial aid, an academy. */
export function hasSavingRoute(c: { costGbp: number | null; freeRoute: string | null }) {
  return c.costGbp !== 0 && Boolean(c.freeRoute);
}

/** The chip on a card: what this actually costs, and whether that can be cut. */
export function costChipLabel(c: { costGbp: number | null; freeRoute: string | null }) {
  if (c.costGbp === 0) return "Free";
  if (c.freeRoute) return `${priceLabel(c.costGbp)} · cheaper route`;
  return priceLabel(c.costGbp);
}

/** Study time as a sentence rather than a number of hours nobody pictures. */
export function studyLabel(hours: number | null | undefined) {
  if (!hours) return null;
  if (hours <= 25) return `${hours}h - a week of evenings`;
  if (hours <= 60) return `${hours}h - a month of evenings`;
  if (hours <= 120) return `${hours}h - a couple of months`;
  return `${hours}h - a long campaign`;
}

/* ----------------------------------------------------------------- demand */

export type DemandByTrack = Partial<Record<CertTrack, number>>;

/**
 * How strongly employers ask for it, on a 0-4 scale.
 *
 * Deliberately coarse. The underlying share is tiny for everything - the
 * biggest number in the September 2026 scan was Security+ at 1.6% of adverts -
 * because most adverts name no certificate at all. Presenting 1.6% as a bar
 * would read as "nobody wants this", when in fact it was the most requested
 * certificate in the corpus by a factor of two. So the scale is relative to
 * what the scan actually found, and the raw count is always shown beside it.
 */
export function demandBand(adverts: number) {
  if (adverts >= 50) return 4;
  if (adverts >= 20) return 3;
  if (adverts >= 8) return 2;
  if (adverts >= 1) return 1;
  return 0;
}

export function demandLabel(adverts: number, countable: boolean) {
  if (!countable) return "Not counted - a route, not a credential";
  if (adverts === 0) return "Never named in the adverts scanned";
  if (adverts === 1) return "1 advert named it";
  return `${adverts} adverts named it`;
}

/** The strongest track for a certificate, for the "mostly asked for by" line. */
export function topDemandTrack(byTrack: DemandByTrack | null | undefined): CertTrack | null {
  if (!byTrack) return null;
  const entries = (Object.entries(byTrack) as [CertTrack, number][]).filter(
    ([t, n]) => n > 0 && t !== "OTHER",
  );
  if (!entries.length) return null;
  return entries.sort((a, b) => b[1] - a[1])[0][0];
}

/* ------------------------------------------------------------------ dates */

export { daysLeft as daysUntil } from "./dates";
