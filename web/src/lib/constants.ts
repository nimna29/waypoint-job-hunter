import type {
  Status, Bucket, WorkMode, EmploymentType, JobCategory, ExperienceLevel,
  LinkCheck, DrivingRequirement,
} from "@prisma/client";
import { TRACK_FIT_DIMENSIONS } from "./track";
import { daysLeft } from "./dates";

/** Status palette mirrors the user's Notion board. */
export const STATUS_META: Record<
  Status,
  { label: string; dot: string; chip: string; order: number }
> = {
  NEW: {
    label: "New",
    dot: "bg-slate-400",
    chip: "bg-slate-500/15 text-slate-300 ring-slate-500/30",
    order: 0,
  },
  IN_PROGRESS: {
    label: "In Progress",
    dot: "bg-blue-400",
    chip: "bg-blue-500/15 text-blue-300 ring-blue-500/30",
    order: 1,
  },
  APPLIED: {
    label: "Applied",
    dot: "bg-amber-400",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    order: 2,
  },
  GOT_REPLY: {
    label: "Got Reply",
    dot: "bg-purple-400",
    chip: "bg-purple-500/15 text-purple-300 ring-purple-500/30",
    order: 3,
  },
  INTERVIEW: {
    label: "Interview",
    dot: "bg-pink-400",
    chip: "bg-pink-500/15 text-pink-300 ring-pink-500/30",
    order: 4,
  },
  SELECTED: {
    label: "Selected",
    dot: "bg-emerald-400",
    chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
    order: 5,
  },
  NOT_SELECTED: {
    label: "Not Selected",
    dot: "bg-zinc-500",
    chip: "bg-zinc-500/15 text-fg-subtle ring-zinc-500/30",
    order: 6,
  },
  GHOSTED: {
    label: "Ghosted",
    dot: "bg-stone-500",
    chip: "bg-stone-500/15 text-stone-400 ring-stone-500/30",
    order: 7,
  },
  ARCHIVED: {
    label: "Archived",
    dot: "bg-neutral-600",
    chip: "bg-neutral-600/15 text-neutral-500 ring-neutral-600/30",
    order: 8,
  },
};

export const STATUS_ORDER: Status[] = (
  Object.keys(STATUS_META) as Status[]
).sort((a, b) => STATUS_META[a].order - STATUS_META[b].order);

/** Statuses that count as "live" applications in the pipeline. */
export const ACTIVE_STATUSES: Status[] = [
  "NEW",
  "IN_PROGRESS",
  "APPLIED",
  "GOT_REPLY",
  "INTERVIEW",
];

/*
 * Every status that can only be reached BY having applied.
 *
 * Added 2026-09-01. The dashboard's "Applied" figure used to
 * count `status = APPLIED` alone, so the running total fell every time they moved
 * a job forward: an application that reached interview, or came back as a no,
 * silently stopped counting as an application. Their words: "after I changed it to
 * different status I can't see how many jobs I have applied in a summarized
 * place". A submitted application is a permanent fact, so the total only ever
 * grows.
 *
 * ARCHIVED is deliberately absent - it is the dismissal state, used for postings
 * they decided not to pursue, and a job archived after applying is rare enough that
 * counting the whole bucket would inflate the number badly.
 */
export const APPLIED_STATUSES: Status[] = [
  "APPLIED",
  "GOT_REPLY",
  "INTERVIEW",
  "SELECTED",
  "NOT_SELECTED",
  "GHOSTED",
];

/**
 * Colours, and fallback wording, for the stored tables. What the main board's three
 * are CALLED depends on where the user searches - homeBucketMeta in lib/home.ts.
 */
export const BUCKET_META: Record<
  Bucket,
  { label: string; blurb: string; accent: string }
> = {
  SCOTLAND: {
    label: "Your area",
    blurb: "Top priority - onsite, hybrid or remote",
    accent: "text-sky-300",
  },
  UK: {
    label: "Your country",
    blurb: "Onsite, hybrid or remote",
    accent: "text-indigo-300",
  },
  INTERNATIONAL_REMOTE: {
    label: "International - Remote only",
    blurb: "Outside your home country, remote only",
    accent: "text-teal-300",
  },
  /* Jobs Abroad (2026-11-02) - on site abroad, each with a named permit route. */
  ABROAD_IRELAND: {
    label: "Ireland",
    blurb: "Critical Skills Employment Permit - Stamp 4 after 21 months",
    accent: "text-emerald-300",
  },
  ABROAD_EUROPE: {
    label: "Europe",
    blurb: "EU Blue Card and national skilled-worker permits",
    accent: "text-cyan-300",
  },
  ABROAD_WORLD: {
    label: "Rest of the world",
    blurb: "New Zealand Green List, Australia, Canada and other skilled routes",
    accent: "text-lime-300",
  },
};

export const WORK_MODE_META: Record<WorkMode, { label: string; chip: string }> = {
  ONSITE: { label: "Onsite", chip: "bg-orange-500/10 text-orange-300 ring-orange-500/25" },
  HYBRID: { label: "Hybrid", chip: "bg-violet-500/10 text-violet-300 ring-violet-500/25" },
  REMOTE: { label: "Remote", chip: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25" },
  UNKNOWN: { label: "Unspecified", chip: "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25" },
};

export const EMPLOYMENT_META: Record<EmploymentType, string> = {
  FULL_TIME: "Full-time",
  INTERNSHIP: "Internship",
  GRADUATE_SCHEME: "Graduate scheme",
  PLACEMENT: "Placement",
  APPRENTICESHIP: "Apprenticeship",
  CONTRACT: "Contract",
  PART_TIME: "Part-time",
  TEMPORARY: "Temporary",
  UNKNOWN: "Unspecified",
};

export const CATEGORY_META: Record<JobCategory, string> = {
  SOFTWARE_ENGINEERING: "Software Engineering",
  SECURITY: "Cyber Security",
  DATA_AI: "Data & AI",
  DEVOPS_CLOUD: "DevOps & Cloud",
  IT_SUPPORT: "IT Support",
  // The Other track - see src/lib/track.ts
  WAREHOUSE: "Warehouse & Logistics",
  PRODUCTION: "Production & Assembly",
  MACHINING: "CNC & Machining",
  HYDRAULICS_WORKSHOP: "Hydraulics & Workshop",
  OTHER: "Other",
};

/**
 * How much experience the job demands. The first four of these are the
 * entry-level ones, and the UI highlights them.
 */
export const LEVEL_META: Record<
  ExperienceLevel,
  { label: string; short: string; chip: string; entry: boolean }
> = {
  INTERN:   { label: "Internship",  short: "Intern",   chip: "bg-cyan-500/15 text-cyan-300 ring-cyan-500/30",       entry: true  },
  ENTRY:    { label: "Entry level", short: "Entry",    chip: "bg-teal-500/15 text-teal-300 ring-teal-500/30",       entry: true  },
  GRADUATE: { label: "Graduate",    short: "Graduate", chip: "bg-sky-500/15 text-sky-300 ring-sky-500/30",          entry: true  },
  JUNIOR:   { label: "Junior",      short: "Junior",   chip: "bg-indigo-500/15 text-indigo-300 ring-indigo-500/30", entry: true  },
  MID:      { label: "Mid level",   short: "Mid",      chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",    entry: false },
  SENIOR:   { label: "Senior",      short: "Senior",   chip: "bg-rose-500/15 text-rose-300 ring-rose-500/30",       entry: false },
  UNKNOWN:  { label: "Unspecified", short: "-",        chip: "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25",       entry: false },
};

/** The levels realistically open to someone starting a UK career. */
export const ENTRY_LEVELS: ExperienceLevel[] = ["INTERN", "ENTRY", "GRADUATE", "JUNIOR"];

/** Employment types that are inherently entry routes. */
export const ENTRY_EMPLOYMENT: EmploymentType[] = [
  "INTERNSHIP", "GRADUATE_SCHEME", "PLACEMENT", "APPRENTICESHIP",
];

/** Fit-score bands, matching .claude/skills/job-fit-scoring/SKILL.md */
export const FIT_BANDS = [
  { min: 9.0, label: "Exceptional", chip: "bg-emerald-500/20 text-emerald-300 ring-emerald-400/40" },
  { min: 8.0, label: "Strong", chip: "bg-green-500/15 text-green-300 ring-green-400/30" },
  { min: 7.0, label: "Good", chip: "bg-lime-500/15 text-lime-300 ring-lime-400/30" },
  { min: 6.0, label: "Worth a shot", chip: "bg-amber-500/15 text-amber-300 ring-amber-400/30" },
  { min: 5.0, label: "Marginal", chip: "bg-orange-500/15 text-orange-300 ring-orange-400/30" },
  { min: 0.0, label: "Skip", chip: "bg-red-500/15 text-red-300 ring-red-400/30" },
] as const;

export function fitBand(score: number | null | undefined) {
  if (score == null) {
    return { label: "Unscored", chip: "bg-zinc-500/15 text-fg-subtle ring-zinc-500/30" };
  }
  return FIT_BANDS.find((b) => score >= b.min) ?? FIT_BANDS[FIT_BANDS.length - 1];
}

/** Labels for the six scoring dimensions on the IT side. Both sides' labels
 *  and weights live in src/lib/track.ts, so there is one source for them. */
export const FIT_DIMENSIONS = TRACK_FIT_DIMENSIONS.IT;

export const FRESHNESS_OPTIONS = [
  { days: 4, label: "4 days" },
  { days: 7, label: "1 week" },
  { days: 14, label: "2 weeks" },
  { days: 30, label: "1 month" },
  { days: 0, label: "All time" },
] as const;

/**
 * What happened last time the apply link was opened.
 *
 * The point of this is the `needsPdf` flag: Glassdoor, Totaljobs, LinkedIn and
 * Reed's own pages all sit behind Cloudflare and answer a script with a 403.
 * When that happens nothing can score the job, so the board has to say so out
 * loud and tell the user to save the page as a PDF - otherwise the row just sits
 * there unscored with no explanation.
 */
export const LINK_CHECK_META: Record<
  LinkCheck,
  { label: string; short: string; chip: string; needsPdf: boolean; hint: string }
> = {
  NOT_CHECKED: {
    label: "Link not checked yet",
    short: "unchecked",
    chip: "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25",
    needsPdf: false,
    hint: "Nobody has tried opening this link yet.",
  },
  OK: {
    label: "Link read successfully",
    short: "read",
    chip: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25",
    needsPdf: false,
    hint: "The posting was read straight off the page.",
  },
  BLOCKED: {
    label: "Blocked - needs a PDF",
    short: "needs PDF",
    chip: "bg-orange-500/15 text-orange-300 ring-orange-500/30",
    needsPdf: true,
    hint: "The site refused an automated read (403/429). Open the link, save the page as a PDF and upload it under Files - then ask Claude to score it.",
  },
  GONE: {
    label: "Posting gone (404)",
    short: "gone",
    chip: "bg-red-500/15 text-red-300 ring-red-500/30",
    needsPdf: false,
    hint: "The link returns 404/410 - the posting has probably been taken down. Delete it, or replace the link.",
  },
  FAILED: {
    label: "Could not read - needs a PDF",
    short: "needs PDF",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
    needsPdf: true,
    hint: "The page loaded but gave nothing usable. Save it as a PDF and upload it under Files.",
  },
  PDF_ADDED: {
    label: "PDF supplied",
    short: "PDF added",
    chip: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
    needsPdf: false,
    hint: "The link was blocked, but you uploaded the page as a PDF and the text was extracted.",
  },
  NO_LINK: {
    label: "No link saved - needs a PDF",
    short: "no link",
    chip: "bg-zinc-500/15 text-fg-subtle ring-zinc-500/30",
    needsPdf: true,
    hint: "This job has no URL at all. Upload the job description as a PDF so it can be scored.",
  },
};

/** The states where the page could not be read. */
export const NEEDS_PDF_CHECKS: LinkCheck[] = ["BLOCKED", "FAILED", "NO_LINK"];

/**
 * Whether the user actually has to go and save this page as a PDF.
 *
 * An unreadable link is only a problem when nothing else supplied the text. The
 * Indeed connector, for instance, returns the full description through its API
 * while `to.indeed.com` links answer a plain fetch with a 403 - those jobs are
 * scoreable and must not be badged as needing anything.
 */
export function needsPdf(job: { linkCheck: LinkCheck; description?: string | null }) {
  return NEEDS_PDF_CHECKS.includes(job.linkCheck) && !job.description?.trim();
}

/* ------------------------------------------------------------- assignments */

export type AssignmentFields = {
  hasAssignment: boolean;
  assignmentDueAt?: Date | string | null;
  assignmentDoneAt?: Date | string | null;
};

/**
 * A task an employer has set that is still to be handed in.
 *
 * `hasAssignment` stays ticked after submission so the job keeps the record of
 * having had one; it is `assignmentDoneAt` that takes it out of the count. That
 * is why this is a function rather than a plain boolean read.
 */
export function assignmentOutstanding(job: AssignmentFields) {
  return job.hasAssignment && !job.assignmentDoneAt;
}

/** Outstanding AND past its due date. Drives the red badge, not the amber one. */
export function assignmentOverdue(job: AssignmentFields, now = new Date()) {
  if (!assignmentOutstanding(job) || !job.assignmentDueAt) return false;
  return daysLeft(job.assignmentDueAt, now)! < 0;
}

/**
 * Days until an outstanding assignment is due. Negative when it is late,
 * null when there is no assignment or no date on it.
 */
export function assignmentDaysLeft(job: AssignmentFields, now = new Date()) {
  if (!assignmentOutstanding(job) || !job.assignmentDueAt) return null;
  return daysLeft(job.assignmentDueAt, now);
}

/**
 * Driving licence. REQUIRED is a hard reject when the user's limits say they hold
 * none, in the same way security clearance is - see lib/limits.ts.
 */
export const DRIVING_META: Record<
  DrivingRequirement,
  { label: string; chip: string } | null
> = {
  NOT_MENTIONED: null,
  DESIRABLE: {
    label: "Driving licence desirable",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
  },
  REQUIRED: {
    label: "Full driving licence required - not eligible",
    chip: "bg-red-500/15 text-red-300 ring-red-500/30",
  },
};
