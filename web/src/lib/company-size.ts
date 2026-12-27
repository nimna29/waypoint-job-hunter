/**
 * Small companies and startups - the board's separate view of them.
 *
 * Added 2026-10-17: "don't focus on big companies, try to
 * find small companies, maybe startups ... looking for employees and team
 * member to their team", and for the results "a separate view ... to have
 * everything clean and organized".
 *
 * The view runs on two job tags rather than a new column, so it needed no schema
 * change. A search session tags a job when it has evidence for the size - the
 * headcount Welcome to the Jungle, Getro or Wellfound states, or the employer's
 * own site - and never on a guess. The source scripts and the dashboard both
 * import from here, so the two cannot disagree about what "small" means.
 */

/** Under 250 staff - the UK's own line between an SME and a large employer. */
export const SMALL_TAG = "small-company";
/** A small company founded in the last ten years, or still raising venture rounds. */
export const STARTUP_TAG = "startup";

export const SMALL_MAX_STAFF = 249;
export const STARTUP_MAX_AGE_YEARS = 10;

export type SizeEvidence = {
  /** Headcount, or the top of a stated band ("11-50" is 50). */
  staff?: number | null;
  founded?: number | null;
  /** A funding stage such as "seed" or "series_a" - a startup whatever its age. */
  stage?: string | null;
};

const EARLY_STAGE = /\b(pre[_ -]?seed|seed|series[_ -]?[ab]|angel|early)\b/i;

/** The tags a job earns from what is known about its employer. Empty when nothing is. */
export function sizeTags(e: SizeEvidence, now = new Date()): string[] {
  if (e.staff == null || e.staff > SMALL_MAX_STAFF) return [];
  const young = e.founded != null && now.getFullYear() - e.founded <= STARTUP_MAX_AGE_YEARS;
  const early = !!e.stage && EARLY_STAGE.test(e.stage);
  return young || early ? [SMALL_TAG, STARTUP_TAG] : [SMALL_TAG];
}

/** The two tables of the Small companies view, startups first. */
export const SIZE_GROUPS = [
  {
    key: "startup",
    label: "Startups",
    blurb: "under 250 staff, founded in the last ten years or still raising early rounds",
    accent: "text-lime-300",
  },
  {
    key: "small",
    label: "Other small companies",
    blurb: "under 250 staff, established",
    accent: "text-cyan-300",
  },
] as const;

/** Which of the two tables a tagged job belongs in. */
export const sizeGroupOf = (tags: string[]) => (tags.includes(STARTUP_TAG) ? "startup" : "small");

/** One line for a candidate's notes, so triage sees the evidence the tag rests on. */
export function sizeNote(e: SizeEvidence, source: string): string {
  const parts = [
    e.staff != null ? `${e.staff} staff` : "headcount unknown",
    e.founded ? `founded ${e.founded}` : null,
    e.stage ? `stage ${e.stage}` : null,
  ].filter(Boolean);
  const tags = sizeTags(e);
  return `SIZE (${source}): ${parts.join(", ")}${tags.length ? ` -> ${tags.join(", ")}` : ""}`;
}
