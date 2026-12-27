import path from "path";
import fs from "fs/promises";
import type { HarvestResult } from "./harvest-progress";
import { SOURCES_DIR } from "./paths";

/**
 * The source registry, for the /settings/sources page.
 *
 * This is a READ-ONLY view. The scripts in web/scripts/sources/ do the searching
 * and own the spend ledgers; this file only describes what each source is and
 * reads back what actually happened, so the user can see at a glance which sources
 * are earning their place and how much of each free allowance is left.
 */

export { SOURCES_DIR };

/** What a person has to do before a source can be used. */
export type SourceAccess =
  /** Nothing. */
  | "ready"
  /** Paste a free key of their own (lib/source-keys.ts). Its id is the KeySource. */
  | "key"
  /** Connect it to their own Claude Code or other agent; the app cannot call it. */
  | "agent";

export type SourceSpec = {
  /** Ledger key and the `source` value written onto imported jobs. */
  id: string;
  name: string;
  /** One line: what it is and why it is in the project. */
  blurb: string;
  /** What it costs and what protects that. */
  cost: string;
  access: SourceAccess;
  /** It can cost real money. */
  paid?: boolean;
  /** The one place it covers. Omitted where it works in most countries. */
  only?: "GB" | "SCOTLAND";
  /** Its npm script, which is also the name of its daily-search steps. */
  script?: string;
  /** An example to run in a copy of the source. The desktop app and Docker have no commands. */
  command?: string;
  /** Free allowance, for the budget bar. Omitted where nothing is metered. */
  cap?: { perRun: number; perDay?: number; perMonth?: number };
};

/**
 * Kept in step with web/scripts/sources/*.ts and docs/connectors.md. If a cap
 * changes in a script, change it here too - a budget bar that lies is worse than
 * no budget bar.
 */
export const SOURCES: SourceSpec[] = [
  {
    id: "adzuna",
    name: "Adzuna",
    blurb:
      "One search over most job boards in each of 19 countries, and the only source with a real posting-date filter. Adverts arrive as a short opening; the app reads the rest when you open one.",
    cost: "Free. 250 searches a day, and the app stops at 200.",
    access: "key",
    script: "search:adzuna",
    command: 'npm run search:adzuna -- --country gb --what "junior developer" --where Leeds',
    cap: { perRun: 40, perDay: 200 },
  },
  {
    id: "reed",
    name: "Reed",
    blurb: "One of the UK's largest job boards, with the employer, salary, dates and a direct link on every advert.",
    cost: "Free, no card. The app stops at 400 searches a day to be polite.",
    access: "key",
    only: "GB",
    script: "search:reed",
    command: 'npm run search:reed -- --keywords "junior developer" --location Leeds',
    cap: { perRun: 60, perDay: 400 },
  },
  {
    id: "brave",
    name: "Brave Search",
    blurb:
      "Web search for a connected agent. It finds adverts on employers' own sites, LinkedIn and local boards that have no feed. It gives links and not adverts, so the agent opens and reads each one.",
    cost: "$5 of free credit a month covers 1,000 searches, and the app stops at 900. Brave asks for a card.",
    access: "key",
    script: "search:brave",
    command: 'npm run search:brave -- --query "junior developer Leeds"',
    cap: { perRun: 60, perMonth: 900 },
  },
  {
    // Shown only to somebody who has set BRAVE_API_KEY_2 in web/.env.
    id: "brave2",
    name: "Brave Search (second key)",
    blurb: "BRAVE_API_KEY_2 in web/.env. The Brave command uses it only when told to, with --key 2.",
    cost: "Its own allowance, capped at 900 a month.",
    access: "ready",
    command: 'npm run search:brave -- --key 2 --query "junior developer Leeds"',
    cap: { perRun: 60, perMonth: 900 },
  },
  {
    id: "boards",
    name: "Remote boards",
    blurb:
      "Remotive, RemoteOK, Arbeitnow and Himalayas. Only adverts open to someone in your country are kept, so the yield is small in most countries.",
    cost: "Free, no key.",
    access: "ready",
    script: "search:boards",
    command: "npm run search:boards",
  },
  {
    id: "getro",
    name: "Startup boards (Getro)",
    blurb: "The job boards of venture funds: every company a fund has backed, on one board, each with its size.",
    cost: "Free, no key.",
    access: "ready",
    script: "search:getro",
    command: "npm run search:getro",
  },
  {
    id: "totaljobs",
    name: "Totaljobs",
    blurb:
      "Agency and mid-size employers that never reach Reed, read in full with salary and closing date. Training providers selling a course as a job are dropped.",
    cost: "Free, no key. Read slowly, to be polite.",
    access: "ready",
    only: "GB",
    script: "search:totaljobs",
    command: "npm run search:totaljobs",
  },
  {
    id: "cwjobs",
    name: "CWJobs",
    blurb: "Totaljobs' IT-only sister board. Mostly agencies, with adverts read in full.",
    cost: "Free, no key. Read slowly, to be polite.",
    access: "ready",
    only: "GB",
    script: "search:cwjobs",
    command: "npm run search:cwjobs",
  },
  {
    id: "jobsac",
    name: "jobs.ac.uk",
    blurb:
      "The universities' own board: IT services, software and research assistant posts that commercial boards rarely carry. PhD, postdoc and lecturing posts are dropped.",
    cost: "Free, no key. Read slowly, to be polite.",
    access: "ready",
    only: "GB",
    script: "search:jobsac",
    command: "npm run search:jobsac -- --preset uk",
  },
  {
    id: "gradcracker",
    name: "Gradcracker",
    blurb:
      "Graduate jobs and placements in STEM, including schemes some employers post nowhere else. Only computing, security, data and IT listings are kept.",
    cost: "Free, no key. It blocks fast readers, so a run can stop early.",
    access: "ready",
    only: "GB",
    script: "search:gradcracker",
    command: "npm run search:gradcracker -- --preset uk",
  },
  {
    id: "grb",
    name: "GRB",
    blurb: "Graduate Recruitment Bureau: graduate schemes and first jobs across the UK. Its own adverts often hide the employer.",
    cost: "Free, no key. Read slowly, to be polite.",
    access: "ready",
    only: "GB",
    script: "search:grb",
    command: "npm run search:grb",
  },
  {
    id: "ats",
    name: "Employers' job boards",
    blurb:
      "Employers' own boards on Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Pinpoint and Recruitee, read in full from the feed behind each careers page.",
    cost: "Free, no key.",
    access: "ready",
    only: "GB",
    script: "search:ats",
    command: "npm run search:ats -- --uk",
  },
  {
    id: "workday",
    name: "Workday careers sites",
    blurb: "Large employers' own careers sites on Workday, for roles that no job board picks up.",
    cost: "Free, no key.",
    access: "ready",
    only: "SCOTLAND",
    script: "search:workday",
    command: "npm run search:workday",
  },
  {
    id: "myjobscotland",
    name: "myjobscotland",
    blurb:
      "Every Scottish council, plus colleges, universities, Police Scotland and many charities. Most of them advertise here and nowhere else. Read in full, with the closing date.",
    cost: "Free, no key. Read slowly, to be polite.",
    access: "ready",
    only: "SCOTLAND",
    script: "search:myjobscotland",
    command: "npm run search:myjobscotland",
  },
  {
    id: "goodmoves",
    name: "goodmoves",
    blurb: "Scottish charities, housing associations and social enterprises. Little IT, but posts here rarely appear anywhere else.",
    cost: "Free, no key. Read slowly, to be polite.",
    access: "ready",
    only: "SCOTLAND",
    script: "search:goodmoves",
    command: "npm run search:goodmoves",
  },
  {
    id: "wttj",
    name: "Welcome to the Jungle",
    blurb:
      "A startup and scale-up board where every advert carries the company's size and founding year. Not in the daily search because it blocks a fast reader.",
    cost: "Free, no key. One page every 8 seconds, so a run is slow on purpose.",
    access: "ready",
    only: "GB",
    script: "search:wttj",
    command: "npm run search:wttj",
  },
  {
    id: "enriched",
    name: "Page reader",
    blurb:
      "Not a search. It opens a job's link and reads the salary, dates and full text from the page. Add job uses it for Fill from the link.",
    cost: "Free, no key.",
    access: "ready",
    script: "enrich",
    command: 'npm run enrich -- --url "<link>"',
  },
  {
    id: "indeed",
    name: "Indeed",
    blurb: "Indeed has no key to paste. It is a connector you switch on in your Claude account, and Claude Code then searches it for you.",
    cost: "Free. Needs an Indeed account and a Claude plan that works with Claude Code.",
    access: "agent",
  },
  {
    id: "apify",
    name: "LinkedIn and Glassdoor, through Apify",
    blurb:
      "Both sites block ordinary readers. Apify is a paid service that reads them, connected to your own agent. The last resort, not the first.",
    cost: "$5 of free credit a month, no card. Each run uses some of it, so have your agent tell you the price first.",
    access: "agent",
    paid: true,
  },
  {
    id: "cvlibrary",
    name: "CV-Library, through Apify",
    blurb: "One of the UK's largest boards. It blocks ordinary readers, so it too is only reached through Apify.",
    cost: "Uses Apify credit: about $0.0015 a job plus $0.005 a run.",
    access: "agent",
    paid: true,
    only: "GB",
  },
];

/** Sources that are known dead ends, shown so nobody retries them. */
export const DEAD_ENDS: { name: string; why: string; usOnly?: boolean }[] = [
  { name: "Claude's built-in web search", why: "Made for the US. It returns little of use for jobs elsewhere.", usOnly: true },
  { name: "Claude's Jobs and Careers connector", why: "US jobs only.", usOnly: true },
  { name: "LinkedIn, Glassdoor", why: "Both refuse automated fetching. Save the page as a PDF and upload it under Files." },
  { name: "CV-Library, Jobsite, Milkround, Bright Network, Prospects", why: "Bot protection answers a script with 403 (checked 2026-10-08). Only paid Apify actors reach them." },
  { name: "Indeed alert links (viewjob?jk=)", why: "Refused to a script (401), and the Indeed connector cannot look up a jk id. Paste the title and company, or save a PDF." },
];

/* ----------------------------------------------------------------- ledgers */

export type Usage = {
  source: string;
  month: string;
  monthRequests: number;
  day: string;
  dayRequests: number;
  lastRun: string | null;
};

export type RunSummary = {
  /** Null for Brave, whose files are not kept. */
  file: string | null;
  ranAt: string | null;
  candidateCount: number | null;
};

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

export async function readUsage(id: string): Promise<Usage | null> {
  const u = await readJson<Usage>(path.join(SOURCES_DIR, `.usage-${id}.json`));
  if (!u) return null;
  // The counters in the file are only meaningful for the period they name; a
  // stale month or day reads as zero, exactly as the scripts treat it.
  const now = new Date().toISOString();
  return {
    ...u,
    monthRequests: u.month === now.slice(0, 7) ? u.monthRequests : 0,
    dayRequests: u.day === now.slice(0, 10) ? u.dayRequests : 0,
  };
}

export type HarvestSummary = {
  startedAt: string;
  finishedAt: string;
  minutes: number;
  results: HarvestResult[];
};

/**
 * What the last daily harvest did - written by scripts/sources/harvest.ts, which
 * the JobHunter-Harvest scheduled task runs every morning (added 2026-10-08).
 */
export async function readHarvest(): Promise<HarvestSummary | null> {
  return readJson<HarvestSummary>(path.join(SOURCES_DIR, ".harvest-last.json"));
}

/** The most recent output file a source wrote, and how much it found. */
export async function lastRun(id: string): Promise<RunSummary | null> {
  let names: string[];
  try {
    names = await fs.readdir(SOURCES_DIR);
  } catch {
    return null;
  }
  // Brave's files are deleted after a day, so its ledger says when it last ran.
  if (id === "brave" || id === "brave2") {
    const ranAt = (await readUsage(id))?.lastRun ?? null;
    return ranAt ? { file: null, ranAt, candidateCount: null } : null;
  }
  const mine = names.filter((n) => n.startsWith(`${id}-`) && n.endsWith(".json")).sort();
  const newest = mine.at(-1);
  if (!newest) return null;

  const data = await readJson<{ ranAt?: string; candidateCount?: number }>(
    path.join(SOURCES_DIR, newest),
  );
  return {
    file: newest,
    ranAt: data?.ranAt ?? null,
    candidateCount: data?.candidateCount ?? 0,
  };
}

/** What Apify has been asked to do, recorded by hand since its runs go via MCP. */
export type ApifyLedger = {
  /** Start date of the billing period, ISO. The legacy `month` key is migrated. */
  period: string;
  month?: string;
  runs: {
    at: string;
    actor: string;
    results: number;
    computeUnits: number;
    costUsd?: number;
    note?: string;
  }[];
  creditUsd: number;
  /** The allowance this period, so the page can render the bar without guessing. */
  creditLimitUsd: number;
  /** Last day of the period, ISO, for the hint under the tile. */
  periodEnd: string;
};

/**
 * ⚠️ Apify's billing period is NOT a calendar month.
 *
 * It can run, say, the 11th to the 10th. Bucketing by calendar month mixed two
 * periods together and overstated the spend by two thirds on 2026-09-21. The
 * window and the allowance are derived exactly as `scripts/sources/apify-record.ts`
 * derives them, so the page and the CLI can never disagree.
 */
const APIFY_ANCHOR_DAY = Math.min(28, Math.max(1, Number(process.env.APIFY_BILLING_ANCHOR_DAY ?? 11)));
const APIFY_BASE_CREDIT_USD = 5;

function apifyPeriod(d = new Date()) {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const startMonth = d.getUTCDate() >= APIFY_ANCHOR_DAY ? m : m - 1;
  const start = new Date(Date.UTC(y, startMonth, APIFY_ANCHOR_DAY));
  const end = new Date(Date.UTC(y, startMonth + 1, APIFY_ANCHOR_DAY));
  end.setUTCDate(end.getUTCDate() - 1);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

/** Bonus credit is dated, so it lapses back to the free $5 on its own. */
function apifyCredit(): number {
  const bonus = process.env.APIFY_MONTHLY_CREDIT_USD;
  if (!bonus) return APIFY_BASE_CREDIT_USD;
  const until = process.env.APIFY_CREDIT_UNTIL;
  if (until && new Date().toISOString().slice(0, 10) > until) return APIFY_BASE_CREDIT_USD;
  return Number(bonus) || APIFY_BASE_CREDIT_USD;
}

export async function readApifyLedger(): Promise<ApifyLedger | null> {
  const l = await readJson<ApifyLedger>(path.join(SOURCES_DIR, ".usage-apify.json"));
  if (!l) return null;
  const { start, end } = apifyPeriod();
  const creditLimitUsd = apifyCredit();

  if (l.period === start) return { ...l, creditLimitUsd, periodEnd: end };

  // A rollover, or a ledger still keyed by calendar month: keep only the runs
  // inside the current period and recompute. The script rewrites the file on
  // its next run; this read is deliberately side-effect free.
  const runs = (l.runs ?? []).filter((r) => (r.at ?? "").slice(0, 10) >= start);
  return {
    period: start,
    runs,
    creditUsd: Number(
      runs.reduce((n, r) => n + (r.costUsd ?? r.computeUnits * 0.2), 0).toFixed(4),
    ),
    creditLimitUsd,
    periodEnd: end,
  };
}
