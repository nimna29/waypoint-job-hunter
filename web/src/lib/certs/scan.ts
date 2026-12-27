/**
 * The demand scanner - which certificates UK employers actually ask for.
 *
 * Deliberately deterministic, exactly like the ATS simulator next door: a
 * string match over job adverts, never a model's opinion. The same corpus
 * always produces the same numbers, so a count that moves means the market
 * moved and not that a prompt was rolled again.
 *
 * This exists to answer the right question (18 September 2026) - not "which
 * certificate is respected"
 * (every list on the internet answers that, and they all disagree) but "which
 * certification are they mostly looking for", in the jobs they are actually
 * applying for. That question is answerable from adverts they already hold:
 * the app's own database, plus the LinkedIn and Glassdoor descriptions already
 * harvested into data/sources.
 */

/** Which half of the plan a job belongs to - current jobs first, future ones after. */
export type CertTrack = "IT_SUPPORT" | "SOFTWARE_CLOUD" | "AI_DATA" | "CYBER" | "OTHER";

export type CertSeed = {
  slug: string;
  name: string;
  code?: string;
  provider: string;
  aliases: string[];
  phase: "NOW" | "NEXT" | "LATER" | "FUTURE";
  level: "FOUNDATION" | "ASSOCIATE" | "PROFESSIONAL" | "EXPERT";
  costGbp?: number | null;
  costNote?: string;
  examFormat?: string;
  studyHours?: number | null;
  validityYears?: number | null;
  url?: string;
  whatItProves?: string;
  whyHim?: string;
  bridge?: string;
  watchOuts?: string;
  tags?: string[];
  freeRoute?: string | null;
  /** False for a route rather than a credential - a free voucher scheme, a
   *  course platform. Adverts mention Coursera as a staff perk, so counting
   *  those as demand would be a lie dressed as a number. */
  demandCountable?: boolean;
};

export type CertTrackFile = {
  track: CertTrack;
  title: string;
  blurb: string;
  order: number;
  certs: CertSeed[];
};

/** One advert, reduced to the only three things the scan needs. */
export type Advert = {
  /** Stable identity, so the same posting harvested twice counts once. */
  key: string;
  title: string;
  company?: string;
  text: string;
  /** Set for jobs in the app's own database; derived from the title otherwise. */
  track?: CertTrack;
  /** A job in the app's database, so the count can link back to it. */
  jobId?: string;
};

export type CertCount = {
  slug: string;
  /** Adverts mentioning it at least once. Adverts, not mentions - an advert
   *  that says Security+ four times is still one employer asking for it. */
  adverts: number;
  byTrack: Record<CertTrack, number>;
  /** A few titles that asked for it, for the "who wants this" line in the UI. */
  samples: { title: string; company?: string; jobId?: string }[];
  /** Jobs on their own board that named it. Clickable evidence, not a number. */
  jobIds: string[];
};

/* ------------------------------------------------------------- the matcher */

/**
 * An alias becomes a word-boundary regex.
 *
 * Two problems make a naive `includes` useless here. "A+" is regex-active and
 * its plus sign would quantify the A; and a bare "CC" or "AWS" inside ordinary
 * prose matches things nobody certified. So: escape everything, then require a
 * boundary that is not a letter, digit or the characters certificates actually
 * use in their names.
 */
function aliasPattern(alias: string) {
  const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "i");
}

export type Matcher = { slug: string; patterns: RegExp[] };

export function buildMatchers(certs: CertSeed[]): Matcher[] {
  return certs.filter((c) => c.demandCountable !== false).map((c) => ({
    slug: c.slug,
    patterns: [c.name, ...(c.aliases ?? [])].filter(Boolean).map(aliasPattern),
  }));
}

/**
 * Titles carry the track when the source does not.
 *
 * Order matters: "security engineer" is cyber even though it says engineer,
 * and "data engineer" is data even though it says engineer, so the narrower
 * tests run first and software engineering catches what is left.
 */
export function classifyTitle(title: string): CertTrack {
  const t = title.toLowerCase();
  if (/(cyber|security|soc analyst|penetration|pen test|infosec|grc|threat)/.test(t)) return "CYBER";
  if (/(machine learning|\bai\b|artificial intelligence|\bml\b|data scien|data engineer|data analyst|analytics|llm)/.test(t))
    return "AI_DATA";
  if (/(support|service desk|helpdesk|help desk|technician|desktop|1st line|first line|2nd line|second line|infrastructure|network engineer|systems administrator|sysadmin|it officer)/.test(t))
    return "IT_SUPPORT";
  if (/(developer|software|engineer|programmer|full.?stack|front.?end|back.?end|devops|cloud|platform|qa|test)/.test(t))
    return "SOFTWARE_CLOUD";
  return "OTHER";
}

const EMPTY_BY_TRACK = (): Record<CertTrack, number> => ({
  IT_SUPPORT: 0,
  SOFTWARE_CLOUD: 0,
  AI_DATA: 0,
  CYBER: 0,
  OTHER: 0,
});

/**
 * Count how many adverts name each certificate.
 *
 * One advert counts once per certificate however many times it repeats the
 * name, because the question is how many employers want it, not how wordy
 * their adverts are.
 */
export function scanAdverts(adverts: Advert[], matchers: Matcher[]) {
  const counts = new Map<string, CertCount>(
    matchers.map((m) => [
      m.slug,
      { slug: m.slug, adverts: 0, byTrack: EMPTY_BY_TRACK(), samples: [], jobIds: [] },
    ]),
  );

  for (const ad of adverts) {
    if (!ad.text || ad.text.length < 200) continue;
    const track = ad.track ?? classifyTitle(ad.title ?? "");
    for (const m of matchers) {
      if (!m.patterns.some((re) => re.test(ad.text))) continue;
      const c = counts.get(m.slug)!;
      c.adverts += 1;
      c.byTrack[track] += 1;
      if (c.samples.length < 8) c.samples.push({ title: ad.title, company: ad.company, jobId: ad.jobId });
      if (ad.jobId && c.jobIds.length < 60) c.jobIds.push(ad.jobId);
    }
  }

  return [...counts.values()].sort((a, b) => b.adverts - a.adverts);
}

/** Share of the corpus, as a percentage with one decimal. */
export function demandShare(adverts: number, corpus: number) {
  if (!corpus) return 0;
  return Math.round((adverts / corpus) * 1000) / 10;
}
