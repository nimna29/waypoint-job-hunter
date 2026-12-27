/**
 * Shared plumbing for the job-source scripts in this folder.
 *
 * Every source script does the same four things: parse a few flags, stay inside
 * whatever the provider gives away for free, write a deduplicated candidate file
 * to data/sources/, and leave the triage and scoring to Claude. This module owns
 * the parts that must behave identically everywhere - above all the spend
 * ledger, because a source that quietly starts costing money is worse than a
 * source that does not exist.
 */
import { createHash } from "crypto";
import fs from "fs";
import path from "path";

export const C = {
  reset: "\x1b[0m", dim: "\x1b[2m", bold: "\x1b[1m",
  red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m", cyan: "\x1b[36m",
};

/* ---------------------------------------------------------------------- cli */

const argv = process.argv.slice(2);

/**
 * True when the script that was RUN is `name` - for a file that is both a
 * command and a library (vault, enrich), so importing it never starts a run.
 *
 * Matched on the file name, not `require.main === module` or `import.meta.url`:
 * in the packaged app every script is bundled into one file (build:scripts),
 * where every module inlined into backup-db.cjs shares its `require.main`, and
 * `import.meta` does not exist at all.
 */
export const isEntry = (name: string) =>
  path.basename(process.argv[1] ?? "").replace(/\.[cm]?[jt]s$/, "") === name;

export const has = (flag: string) => argv.includes(`--${flag}`);

export const val = (flag: string): string | undefined => {
  const i = argv.indexOf(`--${flag}`);
  return i >= 0 ? argv[i + 1] : undefined;
};

/** Every occurrence of a repeatable flag, e.g. --query a --query b. */
export const all = (flag: string): string[] =>
  argv.reduce<string[]>(
    (acc, a, i) => (a === `--${flag}` && argv[i + 1] ? [...acc, argv[i + 1]] : acc),
    [],
  );

export const num = (flag: string, fallback: number) => {
  const v = Number(val(flag) ?? fallback);
  return Number.isFinite(v) ? v : fallback;
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* -------------------------------------------------------------------- paths */

/**
 * data/sources in the data folder (src/lib/paths.ts). In a clone that is the
 * repo's data/sources, exactly as the old path.resolve("../data/sources") from
 * web/ gave; in the desktop app and Docker it is the user's own data folder,
 * which a path relative to the working folder missed (found 2026-11-22, when
 * the daily harvest moved into the app).
 */
import { SOURCES_DIR } from "../../src/lib/paths";
export { SOURCES_DIR };

/* ------------------------------------------------------------------ budget */

/**
 * Caps are deliberately set BELOW each provider's free allowance, so that
 * hitting a cap is a script decision rather than a billing event. `perRun` is
 * the ceiling for a single invocation and always applies; `perDay` and
 * `perMonth` apply only where the provider meters that way.
 */
export type Caps = { perRun: number; perDay?: number; perMonth?: number };

/** What one key has used. `limitedAt`: when the source itself said the limit was reached. */
type KeyUsage = { month: number; day: number; limitedAt?: string };

type Usage = {
  source: string;
  month: string;
  monthRequests: number;
  day: string;
  dayRequests: number;
  lastRun: string | null;
  /** By keyPrint(). Missing in a file from before keys were counted apart (2026-12-26). */
  keys?: Record<string, KeyUsage>;
  limitedAt?: string | null;
};

/** Names a key in the ledger without holding any of it. */
export const keyPrint = (...values: (string | undefined)[]) =>
  createHash("sha256").update(values.join("\n")).digest("hex").slice(0, 16);

const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => new Date().toISOString().slice(0, 7);

const usageFile = (source: string) => path.join(SOURCES_DIR, `.usage-${source}.json`);

/** With `key`, the counts are that key's own: each key has its own allowance. */
export function readUsage(source: string, key?: string): Usage {
  const u = readLedger(source);
  if (!key) return u;
  // Counts from before keys were told apart belong to the one key there was.
  const k = u.keys ? u.keys[key] : { month: u.monthRequests, day: u.dayRequests };
  return { ...u, monthRequests: k?.month ?? 0, dayRequests: k?.day ?? 0, limitedAt: k?.limitedAt ?? null };
}

function readLedger(source: string): Usage {
  const blank: Usage = {
    source,
    month: thisMonth(),
    monthRequests: 0,
    day: today(),
    dayRequests: 0,
    lastRun: null,
  };
  try {
    const u = JSON.parse(fs.readFileSync(usageFile(source), "utf8")) as Usage;
    // Counters reset when their period rolls over, because the free allowance does.
    const sameMonth = u.month === thisMonth();
    const sameDay = u.day === today();
    return {
      ...blank,
      ...u,
      monthRequests: sameMonth ? u.monthRequests : 0,
      dayRequests: sameDay ? u.dayRequests : 0,
      keys: u.keys && Object.fromEntries(
        Object.entries(u.keys).map(([p, k]) => [p, { ...k, month: sameMonth ? k.month : 0, day: sameDay ? k.day : 0 }]),
      ),
      month: thisMonth(),
      day: today(),
    };
  } catch {
    return blank;
  }
}

/**
 * Written before each call, not after: a request that fails or crashes the
 * process can still have been metered, and a ledger that under-reports is the
 * one failure mode that ends in a bill.
 */
export function recordRequest(source: string, key?: string) {
  if (key) claimUsage(source, key);
  const u = readLedger(source);
  u.monthRequests += 1;
  u.dayRequests += 1;
  u.lastRun = new Date().toISOString();
  if (key) {
    const k = u.keys?.[key] ?? { month: 0, day: 0 };
    u.keys = { ...u.keys, [key]: { ...k, month: k.month + 1, day: k.day + 1 } };
  }
  saveLedger(source, u);
}

function saveLedger(source: string, u: Usage) {
  fs.mkdirSync(SOURCES_DIR, { recursive: true });
  fs.writeFileSync(usageFile(source), JSON.stringify(u, null, 2), "utf8");
}

/** Give the counts of an older ledger to the key that made them, before a second key is counted beside it. */
export function claimUsage(source: string, key: string) {
  const u = readLedger(source);
  if (!u.keys) saveLedger(source, { ...u, keys: { [key]: { month: u.monthRequests, day: u.dayRequests } } });
}

/** The source said this key's limit is reached, or it has answered since. */
export function markLimited(source: string, key: string, limited: boolean) {
  claimUsage(source, key);
  const u = readLedger(source);
  const k = u.keys?.[key] ?? { month: 0, day: 0 };
  if (!limited && !k.limitedAt) return;
  u.keys = { ...u.keys, [key]: { ...k, limitedAt: limited ? new Date().toISOString() : undefined } };
  saveLedger(source, u);
}

/** The source says its limit is reached, which is not the same as refusing the key. */
export class LimitReached extends Error {}

/** Some gateways answer 403 when an allowance is used up, so the words decide as well as the number. */
export const saysLimit = (status: number, body: string) =>
  status === 429 || /limits? (is |are |has been |have been )?(reached|exceeded)|quota/i.test(body.slice(0, 1000));

/** How many requests are still allowed right now, across every cap that applies. */
export function remaining(source: string, caps: Caps, key?: string): number {
  const u = readUsage(source, key);
  const limits = [
    caps.perMonth === undefined ? Infinity : caps.perMonth - u.monthRequests,
    caps.perDay === undefined ? Infinity : caps.perDay - u.dayRequests,
  ];
  return Math.max(0, Math.min(...limits));
}

export function printBudget(source: string, caps: Caps, note?: string, key?: string) {
  const u = readUsage(source, key);
  console.log(`${C.bold}${source} budget${C.reset}`);
  if (caps.perMonth !== undefined) {
    console.log(`  this month  ${u.monthRequests} / ${caps.perMonth} requests`);
  }
  if (caps.perDay !== undefined) {
    console.log(`  today       ${u.dayRequests} / ${caps.perDay} requests`);
  }
  console.log(`  per run     ${caps.perRun} requests max`);
  console.log(`  left now    ${remaining(source, caps, key)} requests`);
  if (u.lastRun) console.log(`  last run    ${u.lastRun}`);
  if (note) console.log(`  ${C.dim}${note}${C.reset}`);
  console.log();
}

/**
 * Trims a planned batch to what the caps allow. Returns the batch untouched on a
 * dry run, and exits rather than half-running when there is nothing left.
 */
export function applyBudget<T>(source: string, caps: Caps, batch: T[], dryRun: boolean, key?: string): T[] {
  const capped = batch.slice(0, caps.perRun);
  if (capped.length < batch.length) {
    console.warn(
      `${C.yellow}Run cap: ${batch.length} requests trimmed to ${caps.perRun}.${C.reset}`,
    );
  }
  if (dryRun) return capped;

  const left = remaining(source, caps, key);
  if (left <= 0) {
    printBudget(source, caps, undefined, key);
    console.error(`${C.red}${source}: free allowance used up. Nothing was run.${C.reset}`);
    process.exit(1);
  }
  if (capped.length > left) {
    console.warn(
      `${C.yellow}Only ${left} requests left in the free allowance, ` +
        `trimming this run to ${left}.${C.reset}`,
    );
    return capped.slice(0, left);
  }
  return capped;
}

/* -------------------------------------------------------------------- output */

/**
 * One candidate posting. Field names match `jobInputSchema` wherever the API
 * gives us the value, so triage is a matter of adding judgement - the score, the
 * rationale, the classification - rather than remapping data.
 */
export type Candidate = {
  title: string;
  company: string | null;
  location: string | null;
  applyUrl: string;
  source: string;
  sourceJobId?: string | null;
  postedAt?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
  salaryPeriod?: string | null;
  salaryRaw?: string | null;
  employmentType?: string | null;
  workMode?: string | null;
  /** ISO code, where the source knows which country its results are from. */
  countryCode?: string | null;
  description?: string | null;
  tags?: string[];
  /** Anything the triage step must know but the schema has no field for. */
  notes?: string[];
  foundBy?: string;
};

export function writeSourceFile(
  source: string,
  preset: string | null,
  candidates: Candidate[],
  extra: Record<string, unknown> = {},
  dir = SOURCES_DIR,
): string {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${source}-${preset ?? "custom"}-${stamp}.json`);
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        source,
        preset,
        ranAt: new Date().toISOString(),
        ...extra,
        candidateCount: candidates.length,
        candidates,
      },
      null,
      2,
    ),
    "utf8",
  );
  return file;
}

/* ------------------------------------------------------------------ helpers */

/** Job board descriptions arrive as HTML far more often than not. */
export function stripHtml(html: string | null | undefined): string {
  if (!html) return "";
  return unscramble(decodeHtml(html))
    // Em and en dashes are banned in this project, in generated text as much as
    // in scraped text, so they are normalised on the way in.
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** A numeric entity's character. One out of range is dropped: a bad advert must not stop a whole run. */
const char = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "");

function decodeHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    // Reed encodes pounds and plus signs as numeric entities, so a description
    // arrives full of &#163; and &#43; unless they are decoded here.
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => char(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => char(Number(d)));
}

/** What Windows-1252 shows for the bytes 80 to 9f, back to the byte. Written out: Node 22's own decoder gets it wrong. */
const CP1252 = new Map(
  [
    ..."\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f" +
      "\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178",
  ].map((c, i) => [c, 0x80 + i]),
);
const TRAIL = `[\\u0080-\\u00bf${[...CP1252.keys()].filter((c) => c > "\u00ff").join("")}]`;
const SCRAMBLED = new RegExp(`[\\u00c2-\\u00df]${TRAIL}|[\\u00e0-\\u00ef]${TRAIL}{2}|[\\u00f0-\\u00f4]${TRAIL}{3}`, "g");

/**
 * Undo text that was encoded twice: RemoteOK's feed gives an apostrophe as three
 * characters (2026-12-26). Only text that shows the damage is touched - a control
 * character after an accented letter, or a euro sign after an a with a circumflex.
 */
function unscramble(s: string): string {
  if (!/[\u00c2-\u00f4][\u0080-\u009f]|\u00e2\u20ac/.test(s)) return s;
  return s.replace(SCRAMBLED, (m) => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(m, (c) => CP1252.get(c) ?? c.charCodeAt(0)));
    } catch {
      return m;
    }
  });
}

export const daysAgo = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86_400_000);
};

/** Deduplicate on URL, keeping the first hit and remembering how it was found. */
export function dedupe(candidates: Candidate[]): Candidate[] {
  const seen = new Map<string, Candidate>();
  for (const c of candidates) {
    const key = c.applyUrl.split("?")[0].toLowerCase();
    if (!seen.has(key)) seen.set(key, c);
  }
  return [...seen.values()];
}

/* ------------------------------------------------------------------- gates */

/**
 * Eligibility gates, quoted rather than judged. Shared by the scrapers that read
 * a full advert (Gradcracker, Workday), so both flag the same sentences.
 *
 * Sentences worth quoting to the triage step. Each is a question the scorer has
 * to answer, not a verdict - clearance "may be required" is a query, "you must
 * hold SC" is a reject.
 */
export const GATES: { tag: string; re: RegExp }[] = [
  { tag: "CLEARANCE", re: /security clearance|\bSC\b clearance|\bSC\b security|\bDV\b|developed vetting|\bBPSS\b|\bNPPV\b|UKSV|United Kingdom Security Vetting|national security vetting|\bNSV\b/i },
  { tag: "RESIDENCY", re: /resid(ent|ency|ence) in the UK|UK resid(ent|ency|ence)|lived in the UK|years? of (continuous )?(UK )?residen/i },
  { tag: "NATIONALITY", re: /british citizen|british national|sole british|dual national|nationalit|place of birth|export licen|trade control/i },
  { tag: "STUDENTS-ONLY", re: /penultimate|final[- ]year student|currently (enrolled|studying)|returning to (university|study)|placement year|sandwich|must be studying|year in industry|studying towards a/i },
  { tag: "APPRENTICESHIP", re: /apprenticeship (standard|level)|level [3-7] apprenticeship|training provider|off-the-job training/i },
  { tag: "SPONSORSHIP", re: /sponsor|skilled worker|visa|right to work/i },
  { tag: "DRIVING", re: /driving licen[cs]e|own (vehicle|transport)|full uk licen/i },
  { tag: "GRADUATION", re: /graduat(ed|ing|ion) (in|by|between|within)|expected graduation|recently graduated/i },
];

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12 && s.length < 600);
}

export function gateNotes(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of sentences(text)) {
    for (const g of GATES) {
      if (!g.re.test(s)) continue;
      const key = `${g.tag}:${s.slice(0, 80)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(`${g.tag}: ${s}`);
    }
  }
  return out;
}
