/**
 * Title filters shared by the scrapers that pull a whole board's worth of cards
 * and keep only what belongs on one side of the app - myjobscotland, goodmoves
 * and Totaljobs. Kept in one place so the three boards agree on what an IT job
 * and an Other job are; first written for myjobscotland on 2026-10-02.
 *
 * A title filter is a coarse first cut, not a verdict. Anything it keeps is still
 * read in full and scored; anything it drops is counted in the run summary.
 */

/** Titles that are ours on the IT side. */
export const IT_TITLE =
  /\b(IT|ICT|software|developer|programmer|cyber|information security|security analyst|data (analyst|engineer|officer|scientist)|analytics|digital|systems?|network|infrastructure|technical support|tech support|help ?desk|service desk|1st line|first line|2nd line|second line|(IT|ICT|systems|digital|data|desktop|user) support|support analyst|devops|cloud|web|website|GIS|MIS|database|full[- ]?stack|front[- ]?end|back[- ]?end|machine learning|AI|ML|python|javascript|typescript|react|QA|tester|test (engineer|analyst)|penetration|SOC|application support|platform engineer|site reliability|SRE|SharePoint|Power Platform|CRM)\b/i;

/**
 * "Graduate" on its own. Kept apart from IT_TITLE because on a commercial board
 * it brings in graduate accountants and sales trainees; myjobscotland adds it
 * back for its Graduate category, where it means a council graduate post.
 */
export const GRADUATE_TITLE = /\bgraduate\b/i;

/** Titles that match the words above but are someone else's job. */
export const IT_NOT_OURS =
  /\b(lecturer|teacher|tutor|instructor|pupil|classroom|school technician|green network|traffic|care|nurse|nursery|social work|housing officer|building standards|planning|planner|surveyor|science technician|lab(oratory)? technician|janitor|cleaner|catering|cook|driver|communications officer|marketing|engineering technician|electrical|mechanical|roads|sales|business development|account (manager|executive)|customer success|recruit(er|ment)|fundrais\w*|legal|counsel|solicitor|paralegal)\b/i;

/** Titles that are ours on the Other side - see profile/other-jobs-profile.md. */
export const OTHER_TITLE =
  /\b(warehouse|stores?|storeperson|storekeeper|goods in|picker|packer|parcel|logistics (assistant|operative)|operative|production|assembl\w*|machinist|machine operator|CNC|lathe|hydraulic|hose|workshop|fitter|fabricat\w*|welder|mechanic|depot (assistant|operative|hand)|recycling)\b/i;

/**
 * Out on the Other side: driving, heavy or outdoor labour, trades that need a qualification, and
 * the council "operative" jobs that are cleaning, catering, waste, roads or grounds work - the word
 * operative alone brings in more of those than warehouse posts.
 */
export const OTHER_NOT_OURS =
  /\b(driver|HGV|LGV|chauffeur|gravedigger|labourer|scaffold\w*|groundwork\w*|refuse|waste|plumber|electrician|joiner|bricklayer|plasterer|painter|roofer|gas engineer|care|nurse|clean\w*|hygiene|facilities|soft FM|catering|cook|lighting|roads?|grounds|horticultur\w*|gardener|neighbourhood services|street|janitor|caretaker)\b/i;

/** Both sides: titles above entry level. */
export const SENIOR =
  /\b(senior|lead|manager|head of|principal|chief|director|supervisor|chargehand|team leader|co-?ordinator|vice president|VP|staff|III|IV)\b/i;

/** Unpaid posts. Charity boards carry a lot of them and they are never a job. */
export const UNPAID = /\b(volunteer\w*|trustee\w*|board members?|non-executive|unpaid)\b/i;

export type Side = "IT" | "OTHER";

/** Why a title is not this side's, or null when it is. */
export function titleVerdict(
  title: string,
  side: Side,
  opts: { keepSenior?: boolean; graduateCounts?: boolean } = {},
): string | null {
  const [want, not] = side === "IT" ? [IT_TITLE, IT_NOT_OURS] : [OTHER_TITLE, OTHER_NOT_OURS];
  const wanted = want.test(title) || (side === "IT" && opts.graduateCounts && GRADUATE_TITLE.test(title));
  if (!wanted) return "title is not this side's work";
  if (UNPAID.test(title)) return "unpaid - volunteer or trustee";
  if (not.test(title)) return "someone else's job (care, teaching, driving, sales, a trade not held...)";
  if (!opts.keepSenior && SENIOR.test(title)) return "senior, supervisory or management";
  return null;
}

/**
 * The verdict for a search on the user's own titles (Settings > Where you search).
 * A title holding every word of one they asked for is theirs, whatever the
 * lists above say - somebody searching for "cleaner" wants cleaning jobs.
 */
export function ownTitleVerdict(
  title: string,
  asked: string[],
  side: Side,
  opts: { keepSenior?: boolean } = {},
): string | null {
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? [];
  const has = new Set(words(title));
  if (!asked.some((a) => words(a).every((w) => has.has(w)))) return titleVerdict(title, side, opts);
  if (UNPAID.test(title)) return "unpaid - volunteer or trustee";
  if (!opts.keepSenior && SENIOR.test(title)) return "senior, supervisory or management";
  return null;
}

/** For `--no-senior` on the APIs that have no level filter (Adzuna, Reed). */
export const isSeniorTitle = (title: string) => SENIOR.test(title) || /\bSr\b/i.test(title);
