import { enrichOne, type FailureKind } from "../../scripts/sources/enrich";

/**
 * One job posting read from its own page, in the shape the board uses. Behind the Add
 * job dialog's "Fill from the link" and the agent tool read_found_link. The reading is
 * `npm run enrich`'s: schema.org JobPosting first, else the page's text.
 *
 * Server only.
 */

/** schema.org employmentType -> the board's. */
const EMPLOYMENT: Record<string, string> = {
  FULL_TIME: "FULL_TIME",
  PART_TIME: "PART_TIME",
  CONTRACTOR: "CONTRACT",
  CONTRACT: "CONTRACT",
  TEMPORARY: "TEMPORARY",
  INTERN: "INTERNSHIP",
  INTERNSHIP: "INTERNSHIP",
};

export type Posting = {
  /** "JobPosting": structured data, reliable. "fallback": page text, check it. */
  method: "JobPosting" | "fallback";
  applyUrl: string;
  title: string | null;
  company: string | null;
  location: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  salaryRaw: string | null;
  /** YYYY-MM-DD. */
  postedAt: string | null;
  closingAt: string | null;
  employmentType: string | null;
  description: string | null;
};

export async function readPosting(
  url: string,
): Promise<{ ok: true; posting: Posting } | { ok: false; kind: FailureKind; why: string }> {
  const r = await enrichOne({ title: "", company: null, location: null, applyUrl: url, source: "manual" });
  if (!r.result) return { ok: false, kind: r.failure?.kind ?? "FAILED", why: r.failure?.why ?? "no answer" };
  const c = r.result.candidate;
  return {
    ok: true,
    posting: {
      method: r.result.method,
      applyUrl: c.applyUrl,
      title: c.title || null,
      company: c.company,
      location: c.location,
      salaryMin: c.salaryMin ?? null,
      salaryMax: c.salaryMax ?? null,
      salaryCurrency: c.salaryMin != null || c.salaryMax != null ? c.salaryCurrency ?? null : null,
      salaryPeriod: c.salaryPeriod ?? null,
      salaryRaw: c.salaryRaw ?? null,
      postedAt: c.postedAt ? c.postedAt.slice(0, 10) : null,
      closingAt: c.notes?.map((n) => /^CLOSING DATE: (\d{4}-\d{2}-\d{2})/.exec(n)?.[1]).find(Boolean) ?? null,
      employmentType: (c.employmentType ?? "").toUpperCase().split(/\s*\/\s*/).map((t) => EMPLOYMENT[t]).find(Boolean) ?? null,
      description: c.description ?? null,
    },
  };
}
