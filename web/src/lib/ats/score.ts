/**
 * A deterministic ATS simulator.
 *
 * This is NOT an LLM judging a CV. It is a reimplementation of what applicant
 * tracking systems actually do to a document before a human ever sees it:
 *
 *   1. unzip and linearise the file            -> parseability
 *   2. pull the requisition's skill list       -> requirement extraction
 *   3. string-match those skills in the CV     -> keyword coverage
 *   4. compare the job title                   -> title similarity
 *   5. look for structured fields              -> sections, contact, dates
 *
 * Same input, same score, every time. That is the point: it can be run before
 * and after a tailoring pass and the difference is real rather than a mood.
 *
 * The scale is calibrated against how recruiters configure these systems. Most
 * screen at 70-75% and never look below it, so the bands here treat 75 as the
 * line that matters rather than pretending 50 is a pass. Keyword coverage
 * carries the score - see the note on MAX below for why the document checks
 * deliberately do not.
 */

import { SKILLS, type Skill } from "./dictionary";
import type { DocSignals } from "./docx-text";

/* ------------------------------------------------------------------ types */

export type Zone = "essential" | "responsibility" | "desirable" | "body";

export type Requirement = {
  term: string;
  group: string;
  zone: Zone;
  /** How many times the advert says it. */
  count: number;
  /** Final pull of this requirement, after zone and frequency. */
  weight: number;
  /** True when it came from the unknown-product pass, not the dictionary. */
  discovered?: boolean;
};

export type MatchedRequirement = Requirement & {
  hits: number;
  /** CV sections the term was found in, e.g. ["skills", "experience"]. */
  sections: string[];
  /** True when at least one mention sits in prose rather than a keyword list. */
  evidenced: boolean;
  /** Credit actually awarded, after the skills-list-only discount. */
  credit: number;
};

export type AtsComponent = {
  key: string;
  label: string;
  score: number;
  max: number;
  detail: string;
};

export type AtsIssue = {
  severity: "critical" | "warning" | "note";
  message: string;
  fix: string;
};

export type AtsReport = {
  score: number;
  band: string;
  verdict: string;
  components: AtsComponent[];
  matched: MatchedRequirement[];
  missing: Requirement[];
  /** Present but thin - one mention, or only in the skills list. */
  weak: MatchedRequirement[];
  issues: AtsIssue[];
  stats: {
    cvWords: number;
    requirements: number;
    mustHaves: number;
    mustHavesMatched: number;
    titleMatch: number;
  };
};

/* ------------------------------------------------------- text normalisation */

/**
 * One normal form for the advert and the CV, so matching is symmetric.
 * Hyphens become spaces ("full-stack" == "full stack"); dots, slashes, # and +
 * survive because "Node.js", "TCP/IP", "C#" and "C++" are different terms
 * without them.
 *
 * Line breaks are KEPT. They used to be collapsed along with every other run of
 * whitespace, which silently disabled isKeywordLine - with no newlines the
 * whole CV is one line, so every term looked like it lived in a keyword list.
 * Multi-word phrases still match across a wrapped line because the generated
 * patterns join words with \s+.
 */
export function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/[-_]+/g, " ")
    .replace(/[^\w\s.#+/'&]/g, " ")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-phrase matcher that survives punctuation-bearing terms like "c#". */
function phraseRegex(phrase: string): RegExp {
  const body = escapeRe(normalise(phrase)).replace(/\\?\s+/g, "\\s+");
  return new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, "g");
}

const regexCache = new Map<string, RegExp[]>();

function patternsFor(skill: Skill): RegExp[] {
  const key = skill.term;
  const cached = regexCache.get(key);
  if (cached) return cached;
  const list = [skill.term, ...(skill.aliases ?? [])].map(phraseRegex);
  regexCache.set(key, list);
  return list;
}

function countMatches(haystack: string, patterns: RegExp[]): { count: number; first: number } {
  let count = 0;
  let first = -1;
  for (const re of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(haystack))) {
      count += 1;
      if (first < 0 || m.index < first) first = m.index;
      if (m.index === re.lastIndex) re.lastIndex += 1; // zero-width guard
    }
  }
  return { count, first };
}

/** Every match offset, for working out which CV section a term landed in. */
function matchOffsets(haystack: string, patterns: RegExp[]): number[] {
  const out: number[] = [];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(haystack))) {
      out.push(m.index);
      if (m.index === re.lastIndex) re.lastIndex += 1;
    }
  }
  return out.sort((a, b) => a - b);
}

/* ------------------------------------------------------------- advert zones */

/* Headings are found by offset rather than by line, because text pulled out of
   a .docx often arrives as one unbroken run with no newlines at all. Anything
   after a heading belongs to that zone until the next heading. */
const ZONE_MARKERS: Array<{ zone: Zone; re: RegExp }> = [
  {
    zone: "desirable",
    re: /\b(desirable|nice to have|it would be great|would be an advantage|bonus points|preferred but not|advantageous)\b/g,
  },
  {
    zone: "essential",
    re: /\b(essential|requirements|required skills|you'll bring|you will bring|what we're looking for|what we are looking for|must have|you'll have|you will have|skills and experience|about you|key skills|qualifications|knowledge and skills|person specification)\b/g,
  },
  {
    zone: "responsibility",
    re: /\b(responsibilities|key responsibilities|what you'll be doing|what you will be doing|the role|role purpose|key duties|duties|day to day|accountabilities|main tasks)\b/g,
  },
];

const ZONE_WEIGHT: Record<Zone, number> = {
  essential: 3.0,
  responsibility: 1.5,
  body: 1.0,
  desirable: 0.7,
};

function zoneMap(text: string): Array<{ at: number; zone: Zone }> {
  const marks: Array<{ at: number; zone: Zone }> = [];
  for (const { zone, re } of ZONE_MARKERS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) marks.push({ at: m.index, zone });
  }
  return marks.sort((a, b) => a.at - b.at);
}

function zoneAt(marks: Array<{ at: number; zone: Zone }>, index: number): Zone {
  let zone: Zone = "body";
  for (const m of marks) {
    if (m.at > index) break;
    zone = m.zone;
  }
  return zone;
}

/* ------------------------------------------------- requirement extraction */

/** Acronyms that look like skills and are not. */
const NOT_SKILLS = new Set([
  "it", "uk", "eu", "us", "hr", "cv", "ceo", "cto", "am", "pm", "id", "ok", "faq",
  "nhs", "gdp", "vat", "pdf", "url", "www", "etc", "eg", "ie", "hq", "pa", "phd",
  "and", "the", "for", "you", "our", "we", "job", "role", "team", "work", "day",
]);

/**
 * Catch named products the dictionary has never heard of - "Halo ITSM",
 * "ElectroNeek", "NetSuite". Deliberately conservative: only ALLCAPS acronyms
 * and CamelCase tokens, and only inside a requirements zone, because a loose
 * capitalised-word pass returns the employer's own name as a missing skill.
 */
function discoverProducts(
  raw: string,
  marks: Array<{ at: number; zone: Zone }>,
  companyWords: Set<string>,
): Requirement[] {
  const found = new Map<string, { count: number; zone: Zone }>();
  /* Three characters minimum for an acronym. Two used to be allowed, and part of
     a sister company's name in the blurb was reported as a missing required
     skill. Real two-letter skills (AI, ML, BI) are in the dictionary already. */
  const re = /\b([A-Z][a-z]+[A-Z][A-Za-z]{2,}|[A-Z]{3,6})\b/g;
  let m: RegExpExecArray | null;

  while ((m = re.exec(raw))) {
    const token = m[1];
    const lower = token.toLowerCase();
    if (NOT_SKILLS.has(lower) || lower.length < 3) continue;
    // The employer's own name is not a skill it is asking for.
    if (companyWords.has(lower)) continue;
    // Already a dictionary term or alias? Then it is not a discovery.
    if (SKILLS.some((s) => [s.term, ...(s.aliases ?? [])].some((a) => normalise(a) === lower)))
      continue;

    const zone = zoneAt(marks, m.index);
    if (zone === "body") continue; // only trust the requirement sections

    const prev = found.get(token);
    if (prev) {
      prev.count += 1;
      if (ZONE_WEIGHT[zone] > ZONE_WEIGHT[prev.zone]) prev.zone = zone;
    } else {
      found.set(token, { count: 1, zone });
    }
  }

  return [...found.entries()]
    // A one-off capital in a 6,000 character advert is noise, not a requirement.
    .filter(([, v]) => v.count >= 2)
    .map(([term, v]) => ({
      term,
      group: "discovered",
      zone: v.zone,
      count: v.count,
      weight: 2 * ZONE_WEIGHT[v.zone] * Math.min(1.5, 1 + 0.12 * (v.count - 1)),
      discovered: true,
    }));
}

export function extractRequirements(jobText: string, company = ""): Requirement[] {
  const raw = jobText;
  const norm = normalise(jobText);
  const marks = zoneMap(norm);
  const out: Requirement[] = [];

  for (const skill of SKILLS) {
    const patterns = patternsFor(skill);
    const offsets = matchOffsets(norm, patterns);
    if (!offsets.length) continue;

    // The strongest zone the advert mentions it in wins.
    let zone: Zone = "body";
    for (const off of offsets) {
      const z = zoneAt(marks, off);
      if (ZONE_WEIGHT[z] > ZONE_WEIGHT[zone]) zone = z;
    }

    const count = offsets.length;
    out.push({
      term: skill.term,
      group: skill.group,
      zone,
      count,
      weight: skill.weight * ZONE_WEIGHT[zone] * Math.min(1.5, 1 + 0.12 * (count - 1)),
    });
  }

  /* The employer's own name, so the discovery pass does not return the group
     companies listed in the advert's opening blurb as missing skills. */
  const companyWords = new Set(
    normalise(company).split(/\s+/).filter(Boolean),
  );
  for (const d of discoverProducts(raw, marks, companyWords)) {
    if (!out.some((r) => normalise(r.term) === normalise(d.term))) out.push(d);
  }

  return out.sort((a, b) => b.weight - a.weight);
}

/* ------------------------------------------------------------ CV structure */

const CV_SECTIONS: Array<{ key: string; re: RegExp }> = [
  { key: "profile", re: /\b(profile|summary|personal statement|objective|about me)\b/g },
  { key: "experience", re: /\b(experience|employment|work history|career history)\b/g },
  { key: "education", re: /\b(education|academic|qualifications)\b/g },
  { key: "skills", re: /\b(skills|technical skills|core competencies|competencies)\b/g },
  { key: "certification", re: /\b(certification|certifications|courses|training)\b/g },
  { key: "projects", re: /\b(projects|portfolio|publication|publications)\b/g },
];

function cvSectionMap(norm: string) {
  const marks: Array<{ at: number; key: string }> = [];
  for (const { key, re } of CV_SECTIONS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(norm))) marks.push({ at: m.index, key });
  }
  marks.sort((a, b) => a.at - b.at);
  const present = new Set(marks.map((m) => m.key));
  const sectionAt = (i: number) => {
    let key = "header";
    for (const m of marks) {
      if (m.at > i) break;
      key = m.key;
    }
    return key;
  };
  return { present, sectionAt };
}

/**
 * Is the text around this offset a keyword list rather than a sentence?
 *
 * "React, Node.js, REST APIs, Git, GitHub Actions, OOP" is a list. "Built a new
 * internal monitoring application with Keycloak authentication" is evidence. A
 * recruiter reads the second and skims the first, so the two should not score
 * the same. Heuristic: three or more commas and no sentence-ending full stop
 * before the term within the same line.
 */
function isKeywordLine(text: string, offset: number): boolean {
  const start = text.lastIndexOf("\n", offset) + 1;
  let end = text.indexOf("\n", offset);
  if (end < 0) end = text.length;
  const line = text.slice(start, Math.min(end, start + 600));
  const commas = (line.match(/,/g) ?? []).length;
  const sentences = (line.match(/[a-z]{2}\.\s/g) ?? []).length;
  return commas >= 3 && sentences === 0;
}

/** Largest "N years" figure anywhere in a block of text. */
function maxYears(norm: string): number {
  let max = 0;
  const re = /(\d+)\s*\+?\s*(?:to\s*\d+\s*)?year/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(norm))) max = Math.max(max, Number(m[1]) || 0);
  return max;
}

/* ------------------------------------------------------------------ scoring */

/* Weighting, and why it is lopsided.
 *
 * The first cut had keyword coverage at 40 and the document checks at 35, and
 * it scored a CV matching 58% of a job's required vocabulary as "Strong" -
 * because parseability, headings and contact fields are near-free points for
 * anything built from a competent template. Every CV out of cv:build earns
 * them, so they cannot be what separates one from another.
 *
 * A screening filter is configured on the requisition's skill list. That is
 * what decides whether a person reads the CV, so that is what dominates here.
 * The document checks stay in because failing them is catastrophic - a CV in
 * two columns with the phone number in the header really does vanish - but
 * passing them is table stakes, not an achievement. */
const MAX = {
  mustHave: 55,
  desirable: 8,
  title: 15,
  parse: 10,
  structure: 8,
  profileFit: 4,
} as const;

export type ScoreInput = {
  cvText: string;
  cvHeaderFooterText?: string;
  signals: DocSignals;
  jobTitle: string;
  jobText: string;
  /** Employer name, so its own words are not mistaken for requirements. */
  company?: string;
};

export function scoreCv(input: ScoreInput): AtsReport {
  const { cvText, signals, jobTitle, jobText } = input;
  const headerFooter = input.cvHeaderFooterText ?? "";

  const cvNorm = normalise(cvText);
  const cvWords = cvNorm ? cvNorm.split(/\s+/).length : 0;
  const { present: sectionsPresent, sectionAt } = cvSectionMap(cvNorm);

  const requirements = extractRequirements(jobText, input.company ?? "");
  const issues: AtsIssue[] = [];

  /* ---- 1 & 2. keyword coverage -------------------------------------- */

  const matched: MatchedRequirement[] = [];
  const missing: Requirement[] = [];

  for (const req of requirements) {
    const skill = SKILLS.find((s) => s.term === req.term);
    const patterns = skill ? patternsFor(skill) : [phraseRegex(req.term)];
    const offsets = matchOffsets(cvNorm, patterns);

    if (!offsets.length) {
      missing.push(req);
      continue;
    }

    const sections = [...new Set(offsets.map(sectionAt))];
    /* A term that appears only inside a comma-separated keyword line is real
       but thin: recruiters discount a skills list that no bullet backs up, and
       so does this.
       Judged on the LINE, not the section. The first version asked whether the
       only match sat under the SKILLS heading, which is wrong for this CV
       template - its evidence bullets live under that heading too, so genuinely
       evidenced terms were being flagged as keyword stuffing. */
    const evidenced = offsets.some((o) => !isKeywordLine(cvNorm, o));
    const credit = req.weight * (evidenced ? 1 : 0.85);

    matched.push({ ...req, hits: offsets.length, sections, evidenced, credit });
  }

  const isMust = (r: Requirement) => r.zone === "essential" || r.zone === "responsibility";

  const mustTotal = requirements.filter(isMust).reduce((a, r) => a + r.weight, 0);
  const mustGot = matched.filter(isMust).reduce((a, r) => a + r.credit, 0);
  const niceTotal = requirements.filter((r) => !isMust(r)).reduce((a, r) => a + r.weight, 0);
  const niceGot = matched.filter((r) => !isMust(r)).reduce((a, r) => a + r.credit, 0);

  const mustPct = mustTotal ? mustGot / mustTotal : 1;
  const nicePct = niceTotal ? niceGot / niceTotal : 1;

  /* ---- 3. title match ------------------------------------------------ */

  const titleNorm = normalise(jobTitle);
  const TITLE_STOP = new Set(["a", "an", "the", "and", "or", "of", "for", "in", "to", "x", "m", "f", "d"]);
  const titleTokens = titleNorm.split(" ").filter((t) => t && !TITLE_STOP.has(t));
  const hitTokens = titleTokens.filter((t) => countMatches(cvNorm, [phraseRegex(t)]).count > 0);
  let titleMatch = titleTokens.length ? hitTokens.length / titleTokens.length : 0;
  const exactTitle = titleNorm && countMatches(cvNorm, [phraseRegex(titleNorm)]).count > 0;
  if (exactTitle) titleMatch = 1;

  if (!exactTitle) {
    issues.push({
      severity: titleMatch < 0.6 ? "critical" : "warning",
      message: `The exact job title "${jobTitle}" does not appear in the CV.`,
      fix:
        "Put the advertised title verbatim in the profile paragraph or a skills heading. " +
        "Title similarity is one of the highest-weighted fields in most ATS ranking models.",
    });
  }

  /* ---- 4. parseability ----------------------------------------------- */

  let parse: number = MAX.parse;
  const parseNotes: string[] = [];

  if (signals.bodyChars < 400) {
    parse = 0;
    issues.push({
      severity: "critical",
      message: `Only ${signals.bodyChars} characters of machine-readable text.`,
      fix: "The file is probably a scan or an image. Export a real text-based document.",
    });
    parseNotes.push("almost no extractable text");
  } else {
    if (signals.textBoxChars > 0) {
      parse -= 5;
      parseNotes.push(`${signals.textBoxChars} chars in text boxes`);
      issues.push({
        severity: "critical",
        message: `${signals.textBoxChars} characters sit inside text boxes or shapes.`,
        fix: "Move that content into ordinary paragraphs. Most parsers drop text boxes silently.",
      });
    }
    if (signals.headerFooterChars > 0) {
      const contactish = /@|\+44|\bphone\b|linkedin/i.test(headerFooter);
      parse -= contactish ? 4 : 1;
      parseNotes.push(`${signals.headerFooterChars} chars in header/footer`);
      issues.push({
        severity: contactish ? "critical" : "note",
        message: contactish
          ? "Contact details appear in the page header or footer."
          : `${signals.headerFooterChars} characters live in the header or footer.`,
        fix: contactish
          ? "Repeat name, email and phone in the body of page 1. Many parsers never read headers, so the application arrives with no way to contact you."
          : "Harmless as long as nothing important is only there.",
      });
    }
    const tableShare = signals.bodyChars ? signals.tableChars / signals.bodyChars : 0;
    if (tableShare > 0.25) {
      parse -= 3;
      parseNotes.push(`${Math.round(tableShare * 100)}% of the text is inside tables`);
      issues.push({
        severity: "warning",
        message: `${Math.round(tableShare * 100)}% of the CV text is inside tables.`,
        fix: "Older parsers linearise table cells in the wrong order. Prefer plain paragraphs and tab stops.",
      });
    } else if (signals.tableChars > 0) {
      parseNotes.push("some text in tables");
    }
    if (signals.columns > 1) {
      parse -= 3;
      parseNotes.push(`${signals.columns}-column layout`);
      issues.push({
        severity: "warning",
        message: `The page uses a ${signals.columns}-column layout.`,
        fix: "Single column only. Multi-column CVs get read straight across, interleaving unrelated lines.",
      });
    }
    if (signals.images > 2) {
      parse -= 1;
      parseNotes.push(`${signals.images} images`);
    }
  }
  parse = Math.max(0, parse);

  /* ---- 5. structure and contact -------------------------------------- */

  let structure = 0;
  const wanted = ["profile", "experience", "education", "skills"] as const;
  const foundSections = wanted.filter((s) => sectionsPresent.has(s));
  structure += foundSections.length * 1.25;

  for (const s of wanted) {
    if (!sectionsPresent.has(s)) {
      issues.push({
        severity: "warning",
        message: `No recognisable ${s.toUpperCase()} heading.`,
        fix: `Use the plain word "${s.toUpperCase()}" as the heading. Parsers map content to fields by matching standard headings.`,
      });
    }
  }

  const hasEmail = /[\w.+-]+@[\w-]+\.[\w.]+/.test(cvText);
  const hasPhone = /(\+\d{1,3}[\s-]?)?\(?\d{3,5}\)?[\s-]?\d{3}[\s-]?\d{3,4}/.test(cvText);
  const hasLink = /linkedin|github|https?:\/\/|www\./i.test(cvText);
  if (hasEmail) structure += 1.25;
  else
    issues.push({
      severity: "critical",
      message: "No email address found in the body text.",
      fix: "An ATS that cannot find an email address cannot create a candidate record.",
    });
  if (hasPhone) structure += 1.25;
  else
    issues.push({
      severity: "warning",
      message: "No phone number found in the body text.",
      fix: "Add it to the contact line on page 1.",
    });
  if (hasLink) structure += 0.5;

  // Dates a parser can read: "Sep 2025 - Aug 2026" and similar.
  const dateRuns = (
    cvNorm.match(
      /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]* \d{4}\b|\b(19|20)\d{2} (to|until) ((19|20)\d{2}|present)\b/g,
    ) ?? []
  ).length;
  if (dateRuns >= 4) structure += 1;
  else
    issues.push({
      severity: "warning",
      message: `Only ${dateRuns} parseable date${dateRuns === 1 ? "" : "s"} found.`,
      fix: 'Write every role and course as "Mon YYYY - Mon YYYY". Date ranges are how an ATS computes years of experience.',
    });

  structure = Math.min(MAX.structure, structure);

  /* ---- 6. experience and qualification signals ----------------------- */

  const jdYears = maxYears(normalise(jobText));
  const cvYears = maxYears(cvNorm);
  let profileFit: number = MAX.profileFit;
  if (jdYears > 0) {
    if (cvYears === 0) {
      profileFit -= 2.5;
      issues.push({
        severity: "warning",
        message: `The advert asks for ${jdYears} years but the CV never states a number of years.`,
        fix: `State it plainly - "over ${jdYears}+ years across employment and freelance client work" - so the parser and the recruiter both find it.`,
      });
    } else if (cvYears < jdYears) {
      profileFit -= 2;
      issues.push({
        severity: "note",
        message: `Advert asks for ${jdYears} years; the CV states ${cvYears}.`,
        fix: "Nothing to fix if that is the truth - but make sure the figure quoted is the highest honest one.",
      });
    }
  }
  const degreeAsked = /\b(degree|bsc|msc|hnd|hnc|bachelor|master)\b/.test(normalise(jobText));
  const degreeHeld = /\b(degree|bsc|msc|hnd|hnc|bachelor|master)\b/.test(cvNorm);
  if (degreeAsked && !degreeHeld) profileFit -= 2;
  profileFit = Math.max(0, profileFit);

  /* ---- total --------------------------------------------------------- */

  const components: AtsComponent[] = [
    {
      key: "mustHave",
      label: "Essential keyword match",
      score: round1(mustPct * MAX.mustHave),
      max: MAX.mustHave,
      detail: `${matched.filter(isMust).length} of ${requirements.filter(isMust).length} weighted requirements found`,
    },
    {
      key: "desirable",
      label: "Desirable keyword match",
      score: round1(nicePct * MAX.desirable),
      max: MAX.desirable,
      detail: `${matched.filter((r) => !isMust(r)).length} of ${requirements.filter((r) => !isMust(r)).length} found`,
    },
    {
      key: "title",
      label: "Job title match",
      score: round1(titleMatch * MAX.title),
      max: MAX.title,
      detail: exactTitle
        ? `exact title "${jobTitle}" present`
        : `${hitTokens.length}/${titleTokens.length} title words present, exact title absent`,
    },
    {
      key: "parse",
      label: "Parseability",
      score: round1(parse),
      max: MAX.parse,
      detail: parseNotes.length ? parseNotes.join(", ") : "clean single-column text, nothing hidden",
    },
    {
      key: "structure",
      label: "Structure & contact fields",
      score: round1(structure),
      max: MAX.structure,
      detail: `${foundSections.length}/4 standard headings, ${[hasEmail && "email", hasPhone && "phone", hasLink && "link"].filter(Boolean).join(" + ") || "no contact fields"}`,
    },
    {
      key: "profileFit",
      label: "Experience & qualification signals",
      score: round1(profileFit),
      max: MAX.profileFit,
      detail: jdYears ? `advert asks ${jdYears}y, CV states ${cvYears || "none"}` : "no explicit year requirement",
    },
  ];

  const score = round1(components.reduce((a, c) => a + c.score, 0));

  const { band, verdict } = bandFor(score);

  const weak = matched
    .filter((m) => !m.evidenced)
    .filter(isMust)
    .sort((a, b) => b.weight - a.weight);

  return {
    score,
    band,
    verdict,
    components,
    matched: matched.sort((a, b) => b.weight - a.weight),
    missing: missing.sort((a, b) => b.weight - a.weight),
    weak,
    issues: issues.sort(
      (a, b) => severityRank(a.severity) - severityRank(b.severity),
    ),
    stats: {
      cvWords,
      requirements: requirements.length,
      mustHaves: requirements.filter(isMust).length,
      mustHavesMatched: matched.filter(isMust).length,
      titleMatch: round1(titleMatch * 100),
    },
  };
}

const severityRank = (s: AtsIssue["severity"]) =>
  s === "critical" ? 0 : s === "warning" ? 1 : 2;

const round1 = (n: number) => Math.round(n * 10) / 10;

/* Calibrated against how recruiters actually configure the filter. Most set the
   cut somewhere between 70 and 80 and never open what falls below it, so the
   bands treat 75 as the number that decides whether a human reads the CV. */
export function bandFor(score: number): { band: string; verdict: string } {
  if (score >= 85)
    return { band: "Excellent", verdict: "Clears any realistic filter. Send it." };
  if (score >= 75)
    return { band: "Strong", verdict: "Above the usual 70-75% screening cut. Send it." };
  if (score >= 65)
    return {
      band: "Borderline",
      verdict: "Would pass a lenient filter and fail a strict one. Worth another tailoring pass.",
    };
  if (score >= 50)
    return {
      band: "Weak",
      verdict: "Likely screened out before a human reads it. Fix the missing essentials first.",
    };
  return {
    band: "Fail",
    verdict: "Would not reach a hiring manager. Either the CV needs real work or the job is a poor match.",
  };
}
