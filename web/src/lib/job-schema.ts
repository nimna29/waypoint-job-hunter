import { z } from "zod";
import { trackForCategory } from "./track";
import type { HardLimits } from "./limits";
import { abroadBucketFor, countryName } from "./countries";
import { countryText, currencyFor, inferBucket, type HomeSettings } from "./home";

/**
 * The contract Claude Code writes into data/inbox/*.json.
 * Keep this in sync with .claude/skills/job-search-run/SKILL.md.
 */

export const fitDimension = z.object({
  score: z.number().min(0).max(10),
  note: z.string().default(""),
});

export const fitBreakdownSchema = z.object({
  role: fitDimension,
  stack: fitDimension,
  seniority: fitDimension,
  eligibility: fitDimension,
  value: fitDimension,
  winprob: fitDimension,
});

export const jobInputSchema = z.object({
  // identity
  title: z.string().min(1),
  company: z.string().min(1),
  companyUrl: z.string().url().optional().nullable(),

  // location
  location: z.string().min(1),
  city: z.string().optional().nullable(),
  region: z.string().optional().nullable(),
  /// Left out: the home country (Settings > Where you search).
  country: z.string().optional(),
  countryCode: z.string().length(2).optional(),
  workMode: z.enum(["ONSITE", "HYBRID", "REMOTE", "UNKNOWN"]).default("UNKNOWN"),
  /// The table it goes in. Left out, the importer works it out from the country
  /// and the location. SCOTLAND is the user's own area and UK the rest of
  /// their home country, whatever that is - see lib/home.ts.
  bucket: z
    .enum(["SCOTLAND", "UK", "INTERNATIONAL_REMOTE", "ABROAD_IRELAND", "ABROAD_EUROPE", "ABROAD_WORLD"])
    .optional(),
  /// Jobs Abroad only, and required there: the permit the job would be done on.
  visaRoute: z.string().optional().nullable(),

  // classification
  /// IT, OTHER or ABROAD. Optional: when absent the importer derives it from
  /// `category`, so a WAREHOUSE or MACHINING job can never land on the IT board by
  /// omission. ABROAD is never derived - it has to be written.
  track: z.enum(["IT", "OTHER", "ABROAD"]).optional(),
  employmentType: z
    .enum([
      "FULL_TIME",
      "INTERNSHIP",
      "GRADUATE_SCHEME",
      "PLACEMENT",
      "APPRENTICESHIP",
      "CONTRACT",
      "PART_TIME",
      "TEMPORARY",
      "UNKNOWN",
    ])
    .default("UNKNOWN"),
  category: z
    .enum([
      "SOFTWARE_ENGINEERING",
      "SECURITY",
      "DATA_AI",
      "DEVOPS_CLOUD",
      "IT_SUPPORT",
      "WAREHOUSE",
      "PRODUCTION",
      "MACHINING",
      "HYDRAULICS_WORKSHOP",
      "OTHER",
    ])
    .default("SOFTWARE_ENGINEERING"),
  seniority: z.string().optional().nullable(),
  experienceLevel: z
    .enum(["INTERN", "ENTRY", "GRADUATE", "JUNIOR", "MID", "SENIOR", "UNKNOWN"])
    .default("UNKNOWN"),
  tags: z.array(z.string()).default([]),

  // compensation
  salaryMin: z.number().int().optional().nullable(),
  salaryMax: z.number().int().optional().nullable(),
  /// Left out: the currency of the job's country.
  salaryCurrency: z.string().optional(),
  salaryPeriod: z.string().optional().nullable(),
  salaryRaw: z.string().optional().nullable(),

  // links - applyUrl MUST be the exact posting, never a search page
  applyUrl: z.string().url(),
  source: z.string().min(1),
  sourceJobId: z.string().optional().nullable(),

  // dates (ISO strings)
  postedAt: z.string().datetime().optional().nullable(),
  closingAt: z.string().datetime().optional().nullable(),

  // content
  description: z.string().optional().nullable(),
  summary: z.string().optional().nullable(),

  // fit assessment
  fitScore: z.number().min(0).max(10).optional().nullable(),
  fitVerdict: z.string().optional().nullable(),
  fitBreakdown: fitBreakdownSchema.optional().nullable(),
  fitRationale: z.string().optional().nullable(),
  strengths: z.array(z.string()).default([]),
  gaps: z.array(z.string()).default([]),
  redFlags: z.array(z.string()).default([]),
  keywordsToMirror: z.array(z.string()).default([]),
  provisional: z.boolean().default(false),

  // eligibility
  requiresSecurityClearance: z.boolean().default(false),
  visaSponsorship: z.enum(["AVAILABLE", "NOT_AVAILABLE", "UNKNOWN"]).default("UNKNOWN"),
  /// REQUIRED is refused only when the user says they hold none (lib/limits.ts)
  drivingLicence: z.enum(["NOT_MENTIONED", "DESIRABLE", "REQUIRED"]).default("NOT_MENTIONED"),

  // link health - set when a search could not read the posting's page
  linkCheck: z
    .enum(["NOT_CHECKED", "OK", "BLOCKED", "GONE", "FAILED", "PDF_ADDED", "NO_LINK"])
    .default("NOT_CHECKED"),
  linkCheckNote: z.string().optional().nullable(),

  // tracking
  status: z
    .enum([
      "NEW",
      "IN_PROGRESS",
      "APPLIED",
      "GOT_REPLY",
      "INTERVIEW",
      "SELECTED",
      "NOT_SELECTED",
      "GHOSTED",
      "ARCHIVED",
    ])
    .default("NEW"),
  deadlineAt: z.string().datetime().optional().nullable(),
  contactName: z.string().optional().nullable(),
  contactEmail: z.string().optional().nullable(),
});

export const importFileSchema = z.object({
  searchRun: z
    .object({
      label: z.string(),
      queries: z.any().optional(),
      sources: z.array(z.string()).default([]),
      notes: z.string().optional(),
      /// Which side the sweep was for. Derived from the jobs when absent.
      track: z.enum(["IT", "OTHER", "ABROAD"]).optional(),
    })
    .optional(),
  jobs: z.array(jobInputSchema),
});

type RawJobInput = z.infer<typeof jobInputSchema>;
/** A job with every blank the home country fills in filled in - see withHome. */
export type JobInput = RawJobInput & Required<Pick<RawJobInput, "country" | "countryCode" | "bucket" | "salaryCurrency">>;
export type ImportFile = z.infer<typeof importFileSchema>;

/** Fill in what the file left out - the country, its name and currency, and the table. */
export function withHome(job: RawJobInput, home: HomeSettings): JobInput {
  const countryCode = (job.countryCode ?? home.country).toUpperCase();
  let bucket = job.bucket;
  if (jobTrack(job) === "ABROAD") bucket ??= abroadBucketFor(countryCode);
  else {
    bucket ??= inferBucket({ countryCode, location: job.location, region: job.region }, home);
    // With no area set there is no table for one, so the job would be on a table the board does not draw.
    if (bucket === "SCOTLAND" && !home.area) bucket = "UK";
  }
  return {
    ...job,
    countryCode,
    country: job.country ?? countryName(countryCode),
    bucket,
    salaryCurrency: job.salaryCurrency ?? currencyFor(countryCode) ?? currencyFor(home.country) ?? "USD",
  };
}

/**
 * The rules an import is held to. Two kinds:
 *  - the user's hard limits (lib/limits.ts, Settings > Profile): clearance, a
 *    required driving licence, the minimum fit for a remote job abroad. Passed
 *    in, so the caller decides whose limits apply.
 *  - the board's structure, the same for everyone: outside the home country means
 *    remote on the IT side, the Other side is home only, Jobs Abroad needs a permit route,
 *    and applyUrl is an exact posting.
 */
export function validateBusinessRules(job: JobInput, limits: HardLimits, home: HomeSettings): string[] {
  const errors: string[] = [];
  const here = countryText(home.country);
  const atHome = job.countryCode === home.country;

  if (limits.noClearance && job.requiresSecurityClearance) {
    errors.push("requires security clearance - you said you cannot get it (Settings > Profile)");
  }

  // "Desirable" is fine and is kept; only a requirement is refused.
  if (limits.noDrivingLicence && job.drivingLicence === "REQUIRED") {
    errors.push("requires a full driving licence - you said you do not hold one (Settings > Profile)");
  }

  const ABROAD_BUCKETS = ["ABROAD_IRELAND", "ABROAD_EUROPE", "ABROAD_WORLD"];

  /* Jobs Abroad has its own rules (2026-11-02, their words: "we can change those
     rules for the new tab"). On site is allowed, because relocating is the
     point - but only outside the home country, only in an ABROAD_* table, and only with a
     named work-permit route. A job abroad with no route to a permit is not a
     job they can take, however well it scores. Clearance and licence still apply.
     2026-11-29: IT or Other work (an Other category is scored as Other work), and
     the board draws a table per country from countryCode (Settings > Countries);
     the bucket only has to be the country's ABROAD_* one (countries.ts). */
  if (jobTrack(job) === "ABROAD") {
    if (atHome) errors.push(`a Jobs Abroad job inside ${here} - use the IT or Other side`);
    if (!ABROAD_BUCKETS.includes(job.bucket)) {
      errors.push(`a Jobs Abroad job must be in ${ABROAD_BUCKETS.join(", ")} - for ${job.countryCode} that is ${abroadBucketFor(job.countryCode)}`);
    }
    if (!job.visaRoute?.trim()) {
      errors.push("a Jobs Abroad job needs visaRoute - the work permit it would be done on");
    }
  } else if (ABROAD_BUCKETS.includes(job.bucket)) {
    errors.push(`bucket ${job.bucket} belongs to Jobs Abroad - set track ABROAD`);
  } else if (!atHome) {
    if (job.workMode !== "REMOTE") {
      errors.push(`outside ${here} but not remote - must not be listed. If you would move there for it, use track ABROAD`);
    }
    if (job.bucket !== "INTERNATIONAL_REMOTE") {
      errors.push(`outside ${here} but bucket is not INTERNATIONAL_REMOTE`);
    }
    const min = limits.internationalMinFit;
    if (min != null && (job.fitScore ?? 0) < min) {
      errors.push(
        `outside ${here} with fit ${job.fitScore ?? "unscored"} - your minimum is ${min.toFixed(1)} (Settings > Profile)`,
      );
    }
  }

  /* Warehouse, production and workshop work happens on a site floor. There is
     no remote version of it, so the Other side is the home country only - Other work in
     another country is a move, and goes on Jobs Abroad with its permit. */
  if (jobTrack(job) === "OTHER" && !atHome) {
    errors.push(
      `an Other-track job outside ${here} - this work cannot be done remotely. To list it as a move abroad, set track ABROAD (keeping its Other category) and name the work permit in visaRoute`,
    );
  }

  if (atHome && job.bucket === "INTERNATIONAL_REMOTE") {
    errors.push(`a job in ${here} placed in the INTERNATIONAL_REMOTE bucket`);
  }

  if (job.applyUrl && /^https?:\/\/[^/]+\/?$/.test(job.applyUrl)) {
    errors.push("applyUrl looks like a homepage, not an exact job post");
  }

  return errors;
}

/** The side a job belongs on: as written, or else from its category. */
export function jobTrack(job: Pick<JobInput, "track" | "category">) {
  return job.track ?? trackForCategory(job.category);
}
