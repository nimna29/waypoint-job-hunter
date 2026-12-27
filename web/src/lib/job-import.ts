import type { PrismaClient } from "@prisma/client";
import { importFileSchema, validateBusinessRules, jobTrack, withHome, type JobInput } from "./job-schema";
import { dedupeKey } from "./utils";
import { getLimits } from "./limits";
import { getHome } from "./home";

/**
 * The importer: one file in the data/inbox shape -> rows on the board.
 *
 * Moved out of scripts/import-jobs.ts on 2026-11-22 so the Waypoint MCP server
 * (lib/mcp) imports through exactly the same code as `npm run jobs:import`:
 * the same schema, the same business rules, the same dedupe key and the same
 * rule that a re-import never touches what the user owns (status, notes,
 * pinned, appliedAt, attachments).
 *
 * Upserts on dedupeKey = sha1(source + applyUrl).
 */

export type ImportAction = "created" | "updated" | "rejected" | "would create" | "would update";

export type ImportRow = {
  action: ImportAction;
  title: string;
  company: string;
  track: string;
  fitScore: number | null;
  /** The job's id - absent for a dry run of a new job, and for a rejected one. */
  id?: string;
  /** Why a row was rejected: the business rules it broke. */
  reasons?: string[];
};

export type ImportResult =
  | { ok: false; errors: string[] }
  | {
      ok: true;
      dryRun: boolean;
      searchRun?: string;
      rows: ImportRow[];
      totals: { created: number; updated: number; rejected: number };
    };

function toDate(v: string | null | undefined) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Fields safe to refresh on re-import. Everything the user owns is left out. */
function payloadOf(job: JobInput) {
  return {
    title: job.title,
    company: job.company,
    companyUrl: job.companyUrl ?? null,
    location: job.location,
    city: job.city ?? null,
    region: job.region ?? null,
    country: job.country,
    countryCode: job.countryCode,
    workMode: job.workMode,
    bucket: job.bucket,
    visaRoute: job.visaRoute ?? null,
    employmentType: job.employmentType,
    category: job.category,
    seniority: job.seniority ?? null,
    experienceLevel: job.experienceLevel,
    tags: job.tags,
    salaryMin: job.salaryMin ?? null,
    salaryMax: job.salaryMax ?? null,
    salaryCurrency: job.salaryCurrency,
    salaryPeriod: job.salaryPeriod ?? null,
    salaryRaw: job.salaryRaw ?? null,
    applyUrl: job.applyUrl,
    source: job.source,
    sourceJobId: job.sourceJobId ?? null,
    postedAt: toDate(job.postedAt),
    closingAt: toDate(job.closingAt),
    description: job.description ?? null,
    summary: job.summary ?? null,
    fitScore: job.fitScore ?? null,
    fitVerdict: job.fitVerdict ?? null,
    fitBreakdown: job.fitBreakdown ?? undefined,
    fitRationale: job.fitRationale ?? null,
    strengths: job.strengths,
    gaps: job.gaps,
    redFlags: job.redFlags,
    keywordsToMirror: job.keywordsToMirror,
    provisional: job.provisional,
    scoredAt: job.fitScore != null ? new Date() : null,
    requiresSecurityClearance: job.requiresSecurityClearance,
    visaSponsorship: job.visaSponsorship,
    drivingLicence: job.drivingLicence,
    linkCheck: job.linkCheck,
    linkCheckNote: job.linkCheckNote ?? null,
    linkCheckedAt: job.linkCheck === "NOT_CHECKED" ? null : new Date(),
    deadlineAt: toDate(job.deadlineAt),
    contactName: job.contactName ?? null,
    contactEmail: job.contactEmail ?? null,
  };
}

/**
 * Import one parsed file. `force` writes rows that break a business rule -
 * the CLI's `--force`; the MCP server never passes it, so an agent cannot
 * list a job the rules refuse.
 */
export async function importJobs(
  db: PrismaClient,
  input: unknown,
  opts: { dryRun?: boolean; force?: boolean; via?: string } = {},
): Promise<ImportResult> {
  const parsed = importFileSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) };
  }
  const { searchRun } = parsed.data;
  // The home country and area (Settings > Where you search) decide each job's table.
  const home = await getHome(db);
  const jobs = parsed.data.jobs.map((j) => withHome(j, home));
  const dryRun = Boolean(opts.dryRun);
  // The user's hard limits (Settings > Profile), read once per import.
  const limits = await getLimits(db);
  const via = opts.via ? ` (${opts.via})` : "";

  let runId: string | undefined;
  let runLabel: string | undefined;
  if (searchRun && !dryRun) {
    const run = await db.searchRun.create({
      data: {
        label: searchRun.label,
        queries: searchRun.queries ?? undefined,
        sources: searchRun.sources,
        notes: searchRun.notes,
        jobsFound: jobs.length,
        // A sweep for the backup plan is labelled as one, so the Other board's
        // "Last search" line never reports an IT sweep, and the reverse.
        track:
          searchRun.track ??
          (jobs.length > 0 && jobs.every((j) => jobTrack(j) === "OTHER") ? "OTHER" : "IT"),
      },
    });
    runId = run.id;
    runLabel = run.label;
  }

  const rows: ImportRow[] = [];
  const totals = { created: 0, updated: 0, rejected: 0 };

  for (const job of jobs) {
    const base = { title: job.title, company: job.company, track: jobTrack(job), fitScore: job.fitScore ?? null };
    const violations = validateBusinessRules(job, limits, home);
    if (violations.length > 0 && !opts.force) {
      rows.push({ ...base, action: "rejected", reasons: violations });
      totals.rejected++;
      continue;
    }

    const key = dedupeKey(job.source, job.applyUrl);
    const existing = await db.job.findUnique({ where: { dedupeKey: key }, select: { id: true } });
    const payload = payloadOf(job);

    if (dryRun) {
      rows.push({ ...base, action: existing ? "would update" : "would create", id: existing?.id });
      existing ? totals.updated++ : totals.created++;
      continue;
    }

    if (existing) {
      await db.job.update({
        where: { dedupeKey: key },
        data: {
          ...payload,
          /* The side is theirs once the job exists - they can move it from the job
             page - so a re-import only changes it when the file says so. */
          ...(job.track ? { track: job.track } : {}),
          ...(runId ? { searchRunId: runId } : {}),
          activities: {
            create: {
              type: "SCORED",
              message: `Re-imported from ${job.source}${via}${
                job.fitScore != null ? ` · fit ${job.fitScore.toFixed(1)}` : ""
              }`,
            },
          },
        },
      });
      rows.push({ ...base, action: "updated", id: existing.id });
      totals.updated++;
    } else {
      const created = await db.job.create({
        data: {
          ...payload,
          track: jobTrack(job),
          dedupeKey: key,
          status: job.status,
          searchRunId: runId,
          activities: {
            create: [
              { type: "CREATED", message: `Found via ${job.source}${via}` },
              ...(job.fitScore != null
                ? [{
                    type: "SCORED" as const,
                    message: `Scored ${job.fitScore.toFixed(1)}/10 - ${job.fitVerdict ?? ""}`.trim(),
                  }]
                : []),
            ],
          },
        },
        select: { id: true },
      });
      rows.push({ ...base, action: "created", id: created.id });
      totals.created++;
    }
  }

  return { ok: true, dryRun, searchRun: runLabel, rows, totals };
}
