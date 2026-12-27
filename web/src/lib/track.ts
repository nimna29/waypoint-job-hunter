import type { Bucket, JobCategory, JobTrack } from "@prisma/client";

/*
 * The two sides of the search - added 2026-10-01.
 *
 *   "I need you to add a switch in the Dashboard, which I can switch to totaly
 *    different Job side ... So IT will be primary and everthing else is other."
 *
 * IT is the career: development, security, data, IT support. OTHER is a
 * backup plan that can start now - warehouse work, production lines, and CNC,
 * lathe and hydraulic-hose work. The two never share a board, a count or a pipeline,
 * because a 7.5 for a picker packer and a 7.5 for a graduate developer are
 * different claims on their week.
 *
 * Client-safe. The cookie reader that server pages use is in track-server.ts.
 */

/** The two sides the dashboard switch flips between. Jobs Abroad is a third side
 *  with a tab of its own (/abroad), so it is deliberately not in the switch. */
export const TRACKS: JobTrack[] = ["IT", "OTHER"];

/** Every side, Jobs Abroad included - for scripts, the add dialog and the API. */
export const ALL_TRACKS: JobTrack[] = ["IT", "OTHER", "ABROAD"];

/** The cookie the dashboard switch writes. A cookie, not a URL parameter: the
 *  board's "Clear all" wipes the query string, and clearing a filter must never
 *  throw them back onto the other side of the search. */
export const TRACK_COOKIE = "jh-track";

export const TRACK_META: Record<
  JobTrack,
  {
    label: string;
    title: string;
    blurb: string;
    /** Tailwind classes for the switch when this side is on, and for its chip. */
    on: string;
    chip: string;
    defaultCategory: JobCategory;
    titlePlaceholder: string;
  }
> = {
  IT: {
    label: "IT",
    title: "Job Search Dashboard",
    blurb: "Development, security, data and IT support - the career.",
    on: "bg-accent/20 text-accent-soft ring-accent/50",
    chip: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
    defaultCategory: "SOFTWARE_ENGINEERING",
    titlePlaceholder: "Junior Hardware Engineer",
  },
  OTHER: {
    label: "Other jobs",
    title: "Other Jobs - the backup plan",
    blurb: "Warehouse, production, CNC and machining, hydraulics and workshop work.",
    on: "bg-amber-500/20 text-amber-100 ring-amber-400/50",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    defaultCategory: "WAREHOUSE",
    titlePlaceholder: "Warehouse Operative",
  },
  /* Jobs in another country, and only where the job comes with a work-permit
     route. Added 2026-11-02 for IT work; Other work, and a table per country
     from Settings > Countries, since 2026-11-29. */
  ABROAD: {
    label: "Jobs Abroad",
    title: "Jobs Abroad - work-permit routes",
    blurb: "Jobs outside your home country that come with a work permit - IT, and Other work where a country allows it.",
    on: "bg-emerald-500/20 text-emerald-100 ring-emerald-400/50",
    chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    defaultCategory: "SOFTWARE_ENGINEERING",
    titlePlaceholder: "Graduate Software Engineer (Dublin)",
  },
};

/** The categories that are Other work, never IT. */
export const OTHER_ONLY_CATEGORIES: JobCategory[] = ["WAREHOUSE", "PRODUCTION", "MACHINING", "HYDRAULICS_WORKSHOP"];
const OTHER_ONLY = new Set<JobCategory>(OTHER_ONLY_CATEGORIES);

/** Which categories belong to which side. OTHER (the category) is on both, as
 *  the catch-all for a job that fits none of the named ones. Jobs Abroad holds
 *  both kinds of work since 2026-11-29. */
export const TRACK_CATEGORIES: Record<JobTrack, JobCategory[]> = {
  IT: ["SOFTWARE_ENGINEERING", "SECURITY", "DATA_AI", "DEVOPS_CLOUD", "IT_SUPPORT", "OTHER"],
  OTHER: [...OTHER_ONLY_CATEGORIES, "OTHER"],
  ABROAD: ["SOFTWARE_ENGINEERING", "SECURITY", "DATA_AI", "DEVOPS_CLOUD", "IT_SUPPORT", ...OTHER_ONLY_CATEGORIES, "OTHER"],
};

/** Warehouse, production, machining or workshop work - the Other kind. */
export function isOtherCategory(category: JobCategory | string | null | undefined): boolean {
  return !!category && OTHER_ONLY.has(category as JobCategory);
}

/** The side a job belongs on when nothing said so explicitly. */
export function trackForCategory(category: JobCategory | string | null | undefined): JobTrack {
  return isOtherCategory(category) ? "OTHER" : "IT";
}

/** The dashboard switch's cookie: IT or Other only - Jobs Abroad has its own tab. */
export function parseTrack(value: string | null | undefined): JobTrack {
  return value?.toUpperCase() === "OTHER" ? "OTHER" : "IT";
}

/** Any side, Jobs Abroad included, for the API and the add dialog. */
export function parseAnyTrack(value: string | null | undefined): JobTrack {
  const v = value?.toUpperCase();
  return v === "ABROAD" ? "ABROAD" : v === "OTHER" ? "OTHER" : "IT";
}

/**
 * The six fit dimensions, labelled for each side.
 *
 * The keys are the same on both, so `fitBreakdown` keeps one shape and the
 * importer one schema. What changes is what each one measures - "Tech stack"
 * means nothing on a warehouse job - and the weights, which follow
 * .claude/skills/job-fit-scoring/other-track.md.
 */
export const TRACK_FIT_DIMENSIONS: Record<
  JobTrack,
  readonly { key: string; label: string; weight: number }[]
> = {
  IT: [
    { key: "role", label: "Role match", weight: 0.25 },
    { key: "stack", label: "Tech stack", weight: 0.25 },
    { key: "seniority", label: "Seniority fit", weight: 0.2 },
    { key: "eligibility", label: "Eligibility", weight: 0.15 },
    { key: "value", label: "Career value", weight: 0.1 },
    { key: "winprob", label: "Win probability", weight: 0.05 },
  ],
  OTHER: [
    { key: "role", label: "Role match", weight: 0.2 },
    { key: "stack", label: "Skills & tickets", weight: 0.15 },
    { key: "seniority", label: "Experience asked", weight: 0.15 },
    { key: "eligibility", label: "Getting there & shifts", weight: 0.25 },
    { key: "value", label: "Pay & stability", weight: 0.15 },
    { key: "winprob", label: "Win probability", weight: 0.1 },
  ],
  /* Same keys again. Eligibility becomes the visa route and the move, and it
     weighs more than on the IT side: a perfect job with no permit route is
     not a job they can take. See .claude/skills/job-fit-scoring/abroad-track.md. */
  ABROAD: [
    { key: "role", label: "Role match", weight: 0.25 },
    { key: "stack", label: "Tech stack", weight: 0.2 },
    { key: "seniority", label: "Seniority fit", weight: 0.15 },
    { key: "eligibility", label: "Visa route & move", weight: 0.25 },
    { key: "value", label: "Pay & career value", weight: 0.1 },
    { key: "winprob", label: "Win probability", weight: 0.05 },
  ],
};

/**
 * The rubric a job is scored on. Its side, except Other work on Jobs Abroad
 * (2026-11-29), which is scored as an Other job whose eligibility is the work
 * permit and getting to the site - "Tech stack" means nothing on a warehouse job
 * in Manila. Same six keys, so fitBreakdown keeps one shape.
 */
export type ScoreSide = JobTrack | "ABROAD_OTHER";

export function scoreSide(track: JobTrack, category?: JobCategory | string | null): ScoreSide {
  return track === "ABROAD" && isOtherCategory(category) ? "ABROAD_OTHER" : track;
}

export const SCORE_SIDE_LABEL: Record<ScoreSide, string> = {
  IT: "IT",
  OTHER: "Other jobs",
  ABROAD: "Jobs Abroad",
  ABROAD_OTHER: "Jobs Abroad (Other work)",
};

export const SCORE_DIMENSIONS: Record<ScoreSide, readonly { key: string; label: string; weight: number }[]> = {
  ...TRACK_FIT_DIMENSIONS,
  ABROAD_OTHER: [
    { key: "role", label: "Role match", weight: 0.2 },
    { key: "stack", label: "Skills & tickets", weight: 0.15 },
    { key: "seniority", label: "Experience asked", weight: 0.15 },
    { key: "eligibility", label: "Work permit & getting there", weight: 0.25 },
    { key: "value", label: "Pay & stability", weight: 0.15 },
    { key: "winprob", label: "Win probability", weight: 0.1 },
  ],
};

/** The six dimensions for one job - use this, not TRACK_FIT_DIMENSIONS, wherever a job is in hand. */
export function fitDimensionsFor(track: JobTrack, category?: JobCategory | string | null) {
  return SCORE_DIMENSIONS[scoreSide(track, category)];
}
