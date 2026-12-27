/**
 * Brave Search API source.
 *
 * Brave returns web results, not structured job records, so this script is a
 * DISCOVERY tool: it runs a matrix of job-hunting queries against UK job boards
 * and company career pages, deduplicates the hits, and writes them to
 * data/tmp/ for Claude to triage, fetch and score. The file is deleted after a
 * day (src/lib/brave.ts): Brave's terms allow using its results, not keeping them.
 *
 * Why Brave rather than the built-in WebSearch: the built-in one is US-only.
 * Brave is not, so it actually finds UK postings.
 *
 *   npm run search:brave -- --preset scotland-entry
 *   npm run search:brave -- --preset uk-security --days 7
 *   npm run search:brave -- --query "graduate software engineer Dundee" --query "junior developer Fife"
 *   npm run search:brave -- --preset scotland-entry --dry-run     # show queries, spend nothing
 *   npm run search:brave -- --query "junior developer Toronto" --country CA
 *
 * Cost control. Brave charges $5 per 1,000 requests and credits every account
 * with $5 of free credit each month, so the first 1,000 requests in a calendar
 * month are free. To make sure a run never spills past that, the shared ledger
 * in lib.ts caps how many requests one run may make and refuses to start once
 * the month's free allowance is spent. The request itself and the caps are in
 * src/lib/brave.ts, shared with the app's agent tool, search_web.
 *
 *   npm run search:brave -- --status      # how much of the month is left
 *   npm run search:brave -- --key 2 --query "..."   # spend only the second key
 *
 * Two keys (2026-10-20). BRAVE_API_KEY_2 is a second key with its own ledger
 * (`brave` and `brave2`) and its own cap of 900. A run moves to it when Brave refuses
 * the first, and never because the first has reached its limit (2026-12-26): Brave's
 * terms forbid using several accounts to get past one, so that is the user's own
 * choice, made with --key 2.
 */
import {
  C, Candidate, all, applyBudget, has, num, printBudget,
  sleep, val, writeSourceFile,
} from "./lib";
import { BRAVE_CAPS as CAPS, BRAVE_QUERY_MAX, BraveRefused, askBrave, braveBudget, deleteOldBraveResults, freshnessFor, type BraveResult } from "../../src/lib/brave";
import { SHORT_LIVED_DIR } from "../../src/lib/paths";

const RATE_LIMIT_MS = 1100; // one request a second, well under Brave's 50/s ceiling

/* The caps can be raised by somebody who has decided to pay:
     BRAVE_MONTHLY_CAP=1500 npm run search:brave -- --preset scotland-entry */
const USD_PER_1000 = 5;
const usd = (requests: number) => ((requests / 1000) * USD_PER_1000).toFixed(2);

/** Every key that may be set. The first is used unless Brave refuses it. */
const KEYS = [
  { ledger: "brave", env: "BRAVE_API_KEY" },
  { ledger: "brave2", env: "BRAVE_API_KEY_2" },
];
/** `--key 2` spends only that key - to test a new one, or to save key 1. */
const configuredKeys = () =>
  KEYS.filter((_, i) => !val("key") || Number(val("key")) === i + 1)
    .flatMap((k) => (process.env[k.env] ? [{ ...k, key: process.env[k.env] as string }] : []));
const OTHER_KEY =
  "Another key is set. --key 1 or --key 2 chooses one, at your own risk: Brave's terms forbid using several accounts to get past a limit, and it could close them.";

/* ------------------------------------------------------------------ presets */

/**
 * Site filters are kept SHORT and per-preset. Brave caps a query at 400
 * characters and heavily OR-ed site filters also blunt result ranking, so each
 * preset names only the boards that actually carry that kind of role.
 * Boards that block WebFetch are still worth searching: the result title and
 * snippet usually carry title, company and location, and the user can save the
 * page as a PDF for the full description.
 */
const SITES = {
  /** General UK boards plus the two Scotland-specific ones. */
  general: ["linkedin.com/jobs", "reed.co.uk", "s1jobs.com", "myjobscotland.gov.uk"],
  /** Universities, councils and other public-sector employers. */
  public: ["jobs.ac.uk", "myjobscotland.gov.uk", "s1jobs.com"],
  /** Graduate schemes, placements and apprenticeships. */
  graduate: [
    "gradcracker.com", "brightnetwork.co.uk", "prospects.ac.uk",
    "findapprenticeship.service.gov.uk",
  ],
  /** The Other side: boards that carry warehouse, production and trade jobs. */
  trades: ["linkedin.com/jobs", "s1jobs.com", "uk.indeed.com", "cv-library.co.uk"],
  /** Genuinely worldwide-remote boards. */
  remote: ["remoteok.com", "remotive.com", "weworkremotely.com", "himalayas.app"],
  /**
   * The applicant tracking systems small companies and startups rent. Searching
   * them directly returns only employers' own adverts - no agencies, no
   * aggregators - which is the point of the small-company search (2026-10-17).
   * A bare domain matches every company's subdomain on it.
   */
  startupAts: [
    "jobs.ashbyhq.com", "apply.workable.com", "jobs.lever.co", "recruitee.com",
    "pinpointhq.com", "teamtailor.com", "bamboohr.com", "breezy.hr",
  ],
};

type Preset = { label: string; terms: string[]; locations: string[]; sites?: string[] };

const PRESETS: Record<string, Preset> = {
  "scotland-entry": {
    label: "Scotland, entry level",
    terms: [
      "graduate software engineer", "graduate developer", "junior developer",
      "junior software engineer", "trainee software developer", "software developer apprentice",
      "software engineer internship", "graduate scheme software",
    ],
    locations: ["Dundee", "Edinburgh", "Glasgow", "Fife", "Perth", "Aberdeen", "Scotland"],
    sites: SITES.general,
  },
  "scotland-it": {
    label: "Scotland, broader IT and technical",
    terms: [
      "IT technician", "IT support technician", "service desk analyst", "1st line support",
      "junior systems administrator", "network technician", "application support analyst",
      "junior QA tester", "junior data analyst",
    ],
    locations: ["Dundee", "Angus", "Fife", "Edinburgh", "Glasgow", "Perth"],
    sites: SITES.general,
  },
  "uk-security": {
    label: "UK, entry-level cyber security",
    terms: [
      "graduate cyber security analyst", "junior security analyst", "cyber security internship",
      "graduate penetration tester", "junior SOC analyst", "graduate information security",
    ],
    locations: ["Scotland", "Edinburgh", "Glasgow", "United Kingdom", "remote UK"],
    sites: SITES.general,
  },
  "uk-grad-schemes": {
    label: "UK graduate schemes and internships",
    terms: [
      "graduate scheme technology 2026", "software engineering graduate programme",
      "technology internship 2026", "industrial placement software engineering",
      "degree apprenticeship software",
    ],
    locations: ["Scotland", "United Kingdom"],
    sites: SITES.graduate,
  },
  "scotland-public": {
    label: "Scotland, universities and public sector",
    terms: [
      "software developer", "systems developer", "IT technician",
      "graduate trainee IT", "applications developer", "digital officer",
    ],
    locations: ["Dundee", "Fife", "Edinburgh", "Perth", "Angus", "Scotland"],
    sites: SITES.public,
  },
  /* ---- the Other side. Six terms by four places = 24 requests. ---- */
  "other-tayside": {
    label: "OTHER - around Dundee: warehouse, production, CNC, lathe, hydraulic hose",
    terms: [
      "warehouse operative", "production operative", "CNC operator", "lathe operator",
      "hydraulic hose technician", "workshop assistant",
    ],
    locations: ["Dundee", "Perth", "Fife", "Angus"],
    sites: SITES.trades,
  },
  /* ---- small companies and startups, through their own hiring systems (2026-10-17).
     IT support, hardware, network and internships asked for by name. ---- */
  "startups-scotland": {
    label: "Scotland, small companies and startups - their own ATS boards",
    terms: ["IT support", "IT technician", "network", "junior developer", "graduate", "internship"],
    locations: ["Edinburgh", "Glasgow", "Dundee", "Aberdeen"],
    sites: SITES.startupAts,
  },
  "startups-uk": {
    label: "UK, small companies and startups - their own ATS boards",
    terms: [
      "IT support", "junior software engineer", "graduate software engineer", "internship",
      "network engineer", "junior developer", "hardware", "junior security",
    ],
    locations: ["United Kingdom", "Remote UK"],
    sites: SITES.startupAts,
  },
  "remote-global": {
    label: "Worldwide remote, work from anywhere",
    terms: [
      "junior full stack developer work from anywhere", "remote junior software engineer worldwide",
      "entry level remote developer hire globally",
    ],
    locations: [""],
    sites: SITES.remote,
  },
};

/* --------------------------------------------------------------------- args */

const dryRun = has("dry-run");
const statusOnly = has("status");
const presetName = val("preset");
const customQueries = all("query");
const days = num("days", 14);
const maxQueries = num("max", 40);
const country = val("country") ?? "GB";

function buildQueries(): string[] {
  if (customQueries.length) return customQueries;

  if (!presetName || !PRESETS[presetName]) {
    console.error(`${C.red}Pass --preset <name> or --query "..."${C.reset}`);
    console.error(`\nAvailable presets:`);
    for (const [k, p] of Object.entries(PRESETS)) {
      console.error(`  ${C.cyan}${k.padEnd(18)}${C.reset} ${p.label}`);
    }
    process.exit(1);
  }

  const preset = PRESETS[presetName];
  const sites = has("no-sites") ? [] : (preset.sites ?? SITES.general);
  // One OR-ed site filter keeps each query to a single API call.
  const siteFilter = sites.length ? `(${sites.map((s) => `site:${s}`).join(" OR ")}) ` : "";

  const queries: string[] = [];
  for (const term of preset.terms) {
    for (const loc of preset.locations) {
      const q = `${siteFilter}"${term}"${loc ? ` ${loc}` : ""}`;
      if (q.length > BRAVE_QUERY_MAX - 20) {
        console.warn(`${C.yellow}Query is ${q.length} chars, near Brave's ${BRAVE_QUERY_MAX} limit${C.reset}`);
      }
      queries.push(q);
      if (queries.length >= maxQueries) return queries;
    }
  }
  return queries;
}

/* --------------------------------------------------------------------- main */

async function main() {
  deleteOldBraveResults();
  if (statusOnly) {
    for (const k of KEYS) {
      printBudget(k.ledger, CAPS, `${k.env}${process.env[k.env] ? "" : " - NOT SET"}. ` +
        "$5 of free credit a month covers 1,000 requests");
    }
    return;
  }

  const keys = configuredKeys();
  const other = KEYS.filter((k) => process.env[k.env]).length > 1;
  // applyBudget is asked for the per-run trim only (dry-run mode); the month is the key's own.
  const planned = applyBudget(KEYS[0].ledger, CAPS, buildQueries(), true);
  const now = keys.length ? braveBudget(keys[0].key) : null;
  const left = dryRun || !now ? planned.length : now.left;
  if (left <= 0) {
    printBudget(keys[0].ledger, CAPS);
    console.error(`${C.red}brave: free allowance used up for ${keys[0].env}. Nothing was run.${C.reset}`);
    if (other) console.error(`${C.dim}${OTHER_KEY}${C.reset}`);
    process.exit(1);
  }
  if (planned.length > left) {
    console.warn(`${C.yellow}Only ${left} requests left with ${keys[0].env}, trimming this run to ${left}.${C.reset}`);
  }
  const queries = planned.slice(0, left);

  console.log(`${C.bold}Brave Search${C.reset} ${C.dim}(${presetName ?? "custom"})${C.reset}`);
  console.log(`  queries   ${queries.length}`);
  console.log(`  freshness ${days} days (${freshnessFor(days) ?? "any"})`);
  console.log(`  cost      $${usd(queries.length)} of free credit, $0 out of pocket`);
  console.log(`  key       ${keys[0]?.env ?? "none set"}`);
  console.log(
    `  month     ${now?.used ?? 0} used + ${queries.length} now = ` +
      `${(now?.used ?? 0) + queries.length} of ${CAPS.perMonth}\n`,
  );

  if (dryRun) {
    console.log(`${C.cyan}DRY RUN - no API calls, nothing spent${C.reset}\n`);
    queries.forEach((q, i) => console.log(`  ${String(i + 1).padStart(2)}. ${q}`));
    return;
  }

  if (!keys.length) {
    console.error(`${C.red}BRAVE_API_KEY is not set.${C.reset}`);
    console.error(`\nGet a key. The first 1,000 requests a month are free:`);
    console.error(`  1. https://api-dashboard.search.brave.com/register`);
    console.error(`  2. Subscriptions -> the "Search" plan. A card is required, but every`);
    console.error(`     account gets $5 of credit a month, which covers 1,000 requests.`);
    console.error(`  3. API Keys -> Add API key`);
    console.error(`  4. Add to web/.env:  BRAVE_API_KEY="your-key"`);
    process.exit(1);
  }

  const seen = new Map<string, BraveResult & { query: string }>();
  let failures = 0;

  // The key in use. It moves on when Brave refuses a key, never when one reaches its limit.
  let at = 0;

  for (const [i, q] of queries.entries()) {
    const k = keys[at];
    if (!k) break;
    if (braveBudget(k.key).left <= 0) {
      console.warn(`\n${C.yellow}${k.env} has reached its monthly cap, stopping here.${C.reset}`);
      if (other) console.warn(`${C.dim}${OTHER_KEY}${C.reset}`);
      break;
    }
    process.stdout.write(`  ${C.dim}[${i + 1}/${queries.length}${k.ledger === "brave" ? "" : ` ${k.ledger}`}]${C.reset} `);
    try {
      const results = await askBrave(k.key, { query: q, days, country });
      let fresh = 0;
      for (const r of results) {
        if (!seen.has(r.url)) {
          seen.set(r.url, { ...r, query: q });
          fresh++;
        }
      }
      console.log(`${C.green}${results.length}${C.reset} results, ${C.green}${fresh}${C.reset} new`);
      failures = 0;
    } catch (err) {
      if (err instanceof BraveRefused) {
        console.log(`${C.yellow}${k.env}${C.reset} ${err.message}`);
        if (err.reason === "credit") {
          if (other) console.log(`${C.dim}${OTHER_KEY}${C.reset}`);
          break;
        }
        at++;
        if (keys[at]) console.log(`  ${C.dim}moving to the next key${C.reset}`);
        continue;
      }
      failures++;
      console.log(`${C.red}failed${C.reset} ${err instanceof Error ? err.message : err}`);
      if (failures >= 3) {
        console.error(`\n${C.red}Three consecutive failures, stopping.${C.reset}`);
        break;
      }
    }
    if (i < queries.length - 1) await sleep(RATE_LIMIT_MS);
  }

  const results = [...seen.values()];

  // Brave returns links rather than job records, so most Candidate fields are
  // simply unknown here. Emitting the same shape as the other sources still pays
  // off: triage reads one format regardless of where a lead came from.
  const candidates: Candidate[] = results.map((r) => ({
    title: r.title,
    company: null,
    location: null,
    applyUrl: r.url,
    source: "brave",
    description: r.description,
    notes: [
      "Brave gives a link and a snippet only - open the posting for the real detail",
      ...(r.age || r.page_age ? [`Brave says: ${r.age ?? r.page_age}`] : []),
    ],
    foundBy: r.query,
  }));

  const file = writeSourceFile("brave", presetName ?? null, candidates, {
    freshnessDays: days,
    queriesRun: queries.length,
  }, SHORT_LIVED_DIR);

  console.log(`\n${C.bold}Done.${C.reset} ${candidates.length} unique results -> ${file}`);
  console.log(`${C.dim}Deleted after a day: Brave's terms do not allow keeping its results.${C.reset}`);
  for (const k of keys) {
    const after = braveBudget(k.key);
    console.log(
      `${C.dim}${k.env}: ${after.used}/${after.cap} requests used this month, ` +
        `${after.left} left ($${usd(after.used)} of its $5 credit).${C.reset}`,
    );
  }
  console.log(
    `${C.dim}Next: Claude triages that file, fetches the promising postings, scores them, ` +
      `and writes a data/inbox/*.json for import.${C.reset}`,
  );
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
