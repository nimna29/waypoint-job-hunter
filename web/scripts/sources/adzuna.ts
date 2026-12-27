/**
 * Adzuna source.
 *
 * Adzuna aggregates most of the UK boards at once, which makes it the widest net
 * here, and it is the only source with a real date filter (`max_days_old`) and
 * usable salary data. Its weakness is the description: the API returns a
 * truncated snippet, never the full text, so a posting that scores well still
 * has to be opened before it can be written up properly.
 *
 *   npm run search:adzuna -- --preset scotland-entry
 *   npm run search:adzuna -- --preset uk-grad-schemes --days 7
 *   npm run search:adzuna -- --what "junior developer" --where Dundee
 *   npm run search:adzuna -- --country us --what "junior developer" --where Texas --distance 0
 *   npm run search:adzuna -- --preset scotland-entry --dry-run
 *   npm run search:adzuna -- --status
 *
 * Cost: the free tier allows 250 calls a day. The caps below sit at 200 a day
 * and 40 per run so a bad afternoon cannot burn through it.
 */
import {
  C, Caps, Candidate, LimitReached, all, applyBudget, daysAgo, dedupe, has, keyPrint, markLimited, num,
  printBudget, readUsage, recordRequest, remaining, saysLimit, sleep, stripHtml, val, writeSourceFile,
} from "./lib";
import { isSeniorTitle } from "./titles";
import { ADZUNA_COUNTRIES, adzunaCovers } from "../../src/lib/adzuna-countries";
import { countryName } from "../../src/lib/countries";
import { currencyFor } from "../../src/lib/home";

/** `--country us`: Adzuna runs one board per country. The UK when not given, as it always was. */
const country = (val("country") ?? "gb").toUpperCase();
const API = `https://api.adzuna.com/v1/api/jobs/${country.toLowerCase()}/search/1`;
const CURRENCY = currencyFor(country) ?? "USD";
const PLACE = country === "GB" ? "UK" : countryName(country);
const RATE_LIMIT_MS = 1100; // free tier also meters per minute, so stay slow
const CAPS: Caps = { perRun: 40, perDay: 200 };
/** The limits are counted for the key this run was given (web/.env, or the default in the app). */
const KEY = keyPrint(process.env.ADZUNA_APP_ID?.trim(), process.env.ADZUNA_APP_KEY?.trim());
const RESULTS_PER_PAGE = 50;

/* ------------------------------------------------------------------ presets */

/**
 * Adzuna matches `what` loosely, so an unconstrained "junior developer" search
 * near Dundee came back with a Junior Sous Chef. Pinning the category is what
 * makes the results usable; `it-jobs` is Adzuna's slug for technology roles.
 */
const DEFAULT_CATEGORY = "it-jobs";

type Preset = {
  label: string;
  what: string[];
  where: string[];
  distance?: number;
  /** Adzuna category slug, or null to search every category. */
  category?: string | null;
  /**
   * Match `what` against the job TITLE only (Adzuna's `title_only`). The Other
   * presets search every category, and a loose "warehouse operative" match on
   * the whole advert would bring back every job that mentions a warehouse.
   */
  titleOnly?: boolean;
  /** Adzuna's `part_time=1`. Also available ad hoc as --part-time. */
  partTime?: boolean;
};

/* The Other side - see the note on the same lists in reed.ts. */
const OTHER_WHAT = [
  "warehouse operative", "warehouse assistant", "picker packer", "parcel sorter",
  "goods in operative", "production operative", "assembly operative", "machine operator",
  "CNC operator", "CNC machinist", "lathe operator", "trainee machinist",
  "hydraulic hose", "workshop assistant",
];
const TRADES_WHAT = [
  "CNC operator", "trainee CNC", "CNC machinist", "lathe operator", "trainee machinist",
  "hydraulic hose technician", "hose assembly", "workshop technician",
];

/**
 * Same tiering as Reed: all of Scotland, then all of the UK. Adzuna accepts
 * `where=Scotland` and returns the whole country, so a region search replaces a
 * list of cities and costs one request instead of six.
 */
const PRESETS: Record<string, Preset> = {
  scotland: {
    label: "TIER 1 - all of Scotland, entry level",
    what: [
      "graduate software engineer", "graduate developer", "junior developer",
      "junior software engineer", "trainee software developer", "software developer apprentice",
      "entry level developer", "graduate scheme software", "junior data analyst",
      "junior QA tester", "IT technician", "first line support", "junior IT support",
    ],
    where: ["Scotland"],
    distance: 0,
  },
  uk: {
    label: "TIER 2 - the whole UK, entry level",
    what: [
      "graduate software engineer", "graduate developer", "junior developer",
      "junior software engineer", "trainee software developer", "software developer apprentice",
      "entry level developer", "graduate scheme software", "junior data analyst",
      "junior QA tester", "IT technician", "first line support", "junior IT support",
    ],
    where: [""],
  },
  "scotland-cities": {
    label: "Scotland by city - a deeper second pass",
    what: [
      "graduate software engineer", "junior developer", "trainee software developer",
      "software developer apprentice", "junior software engineer",
    ],
    where: ["Dundee", "Edinburgh", "Glasgow", "Perth", "Aberdeen", "Stirling", "Inverness"],
    distance: 25,
  },
  "scotland-it": {
    label: "Scotland, broader IT and technical",
    what: [
      "IT technician", "service desk analyst", "first line support",
      "junior systems administrator", "junior data analyst", "junior QA",
    ],
    where: ["Scotland"],
    distance: 0,
  },
  "uk-security": {
    label: "UK, entry-level cyber security",
    what: ["graduate cyber security", "junior security analyst", "SOC analyst"],
    where: ["Scotland", ""],
    distance: 0,
  },
  "uk-grad-schemes": {
    label: "UK graduate schemes and placements",
    what: [
      "graduate scheme technology", "graduate programme software",
      "industrial placement software", "degree apprenticeship software",
    ],
    where: ["Scotland", ""],
    distance: 0,
    // Adzuna files schemes under graduate-jobs, not it-jobs, and a search can
    // only name one category - so this preset trades tech focus for grad focus.
    category: "graduate-jobs",
  },
  /*
   * Sponsorship and part-time, added 2026-10-02 - extra passes on top of the
   * ordinary ones, never a replacement. Adzuna's `what` matches the advert
   * text, so "no sponsorship" also matches: read it.
   */
  "uk-sponsorship": {
    label: "UK, IT roles whose advert mentions visa sponsorship",
    what: [
      "visa sponsorship graduate", "visa sponsorship junior", "visa sponsorship support",
      "skilled worker visa",
    ],
    where: ["Scotland", ""],
    distance: 0,
  },
  "it-part-time": {
    label: "Part-time IT roles - Scotland, then the UK",
    what: ["IT support", "developer", "data analyst", "service desk", "cyber security"],
    where: ["Scotland", ""],
    distance: 0,
    partTime: true,
  },
  /* ---- the Other side: every category, matched on the title ---- */
  "other-tayside": {
    label: "OTHER 1 - within 40 km of Dundee: warehouse, production, CNC, workshop",
    what: OTHER_WHAT,
    where: ["Dundee"],
    // Adzuna's radius is in km; 40 km is Reed's 25 miles, and reaches Perth.
    distance: 40,
    category: null,
    titleOnly: true,
  },
  "other-scotland": {
    label: "OTHER 2 - all of Scotland: warehouse, production, CNC, workshop",
    what: OTHER_WHAT,
    where: ["Scotland"],
    distance: 0,
    category: null,
    titleOnly: true,
  },
  "other-trades-uk": {
    label: "OTHER 3 - the whole UK, skilled trades only (CNC, lathe, hydraulic hose)",
    what: TRADES_WHAT,
    where: [""],
    category: null,
    titleOnly: true,
  },
};

/* --------------------------------------------------------------------- args */

const dryRun = has("dry-run");
const statusOnly = has("status");
const presetName = val("preset");
/** Leave out titles that say senior, lead, manager and the like. */
const noSenior = has("no-senior");
/** Names the output file of a --what run; the daily harvest passes one per pass. */
const label = val("label")?.replace(/[^a-z0-9-]/gi, "") || null;
const days = num("days", 14);

type Search = {
  what: string; where: string; distance: number; category: string | null; titleOnly?: boolean;
  partTime?: boolean;
};

function buildSearches(): Search[] {
  const category = has("any-category") ? null : val("category") ?? DEFAULT_CATEGORY;

  const what = all("what");
  if (what.length) {
    const where = all("where").length ? all("where") : [""];
    return what.flatMap((w) =>
      where.map((l) => ({
        what: w, where: l, distance: num("distance", 25), category, partTime: has("part-time"),
        titleOnly: has("title-only"),
      })),
    );
  }

  if (!presetName || !PRESETS[presetName]) {
    console.error(`${C.red}Pass --preset <name> or --what "..."${C.reset}`);
    console.error(`\nAvailable presets:`);
    for (const [k, p] of Object.entries(PRESETS)) {
      console.error(`  ${C.cyan}${k.padEnd(18)}${C.reset} ${p.label}`);
    }
    process.exit(1);
  }

  const p = PRESETS[presetName];
  return p.what.flatMap((w) =>
    p.where.map((l) => ({
      what: w,
      where: l,
      distance: p.distance ?? 25,
      category: p.category === undefined ? category : p.category,
      titleOnly: p.titleOnly,
      partTime: (p.partTime ?? false) || has("part-time"),
    })),
  );
}

/* ------------------------------------------------------------------- client */

type AdzunaJob = {
  id: string;
  title: string;
  description: string;
  created: string;
  redirect_url: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string;
  contract_type?: string;
  contract_time?: string;
  category?: { label?: string };
};

async function adzunaSearch(s: Search, appId: string, appKey: string): Promise<AdzunaJob[]> {
  const url = new URL(API);
  url.searchParams.set("app_id", appId);
  url.searchParams.set("app_key", appKey);
  url.searchParams.set("results_per_page", String(RESULTS_PER_PAGE));
  // title_only replaces `what`: it searches the title and nothing else.
  url.searchParams.set(s.titleOnly ? "title_only" : "what", s.what);
  if (s.where) {
    url.searchParams.set("where", s.where);
    // distance 0 means "no radius", which is what a whole-region search needs.
    if (s.distance > 0) url.searchParams.set("distance", String(s.distance));
  }
  if (s.category) url.searchParams.set("category", s.category);
  if (s.partTime) url.searchParams.set("part_time", "1");
  url.searchParams.set("max_days_old", String(days));
  url.searchParams.set("sort_by", "date");
  url.searchParams.set("content-type", "application/json");

  const res = await fetch(url, { headers: { Accept: "application/json" } });

  const body = res.ok ? "" : await res.text();
  // Its limits are per minute, day, week and month.
  if (!res.ok && saysLimit(res.status, body)) throw new LimitReached(`Adzuna says the limit is reached (${res.status}).`);
  if (res.status === 401 || res.status === 403) {
    throw new Error(
      "Adzuna rejected the credentials (401/403). Check ADZUNA_APP_ID and ADZUNA_APP_KEY in " +
        "web/.env against developer.adzuna.com",
    );
  }
  if (!res.ok) throw new Error(`Adzuna returned ${res.status}: ${body.slice(0, 200)}`);

  const json = (await res.json()) as { results?: AdzunaJob[] };
  return json.results ?? [];
}

/* ---------------------------------------------------------------- transform */

function employmentType(j: AdzunaJob): string | null {
  const bits = [j.contract_type, j.contract_time].filter(Boolean);
  return bits.length ? bits.join(" / ").replace(/_/g, " ") : null;
}

const money = (n: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: CURRENCY, maximumFractionDigits: 0 }).format(n);

function salaryRaw(j: AdzunaJob): string | null {
  const min = j.salary_min ? Math.round(j.salary_min) : null;
  const max = j.salary_max ? Math.round(j.salary_max) : null;
  if (min === null && max === null) return null;
  const body = min !== null && max !== null && min !== max
    ? `${money(min)} - ${money(max)}`
    : money((min ?? max)!);
  // A predicted salary is Adzuna's guess, not the employer's offer. Saying so
  // matters: quoting an estimate back at an employer is a bad look.
  return j.salary_is_predicted === "1" ? `${body} a year (Adzuna estimate, not stated)` : `${body} a year`;
}

/* --------------------------------------------------------------------- main */

async function main() {
  if (!adzunaCovers(country)) {
    console.error(`${C.red}Adzuna has no job board for "${country}".${C.reset} It covers: ${[...ADZUNA_COUNTRIES].join(", ")}`);
    process.exit(1);
  }
  if (statusOnly) {
    printBudget("adzuna", CAPS, "free tier is 250 calls a day, capped here at 200", KEY);
    return;
  }

  const planned = buildSearches();
  const searches = applyBudget("adzuna", CAPS, planned, dryRun, KEY);

  console.log(`${C.bold}Adzuna${C.reset} ${C.dim}(${presetName ?? label ?? "custom"}, ${PLACE})${C.reset}`);
  console.log(`  searches  ${searches.length}`);
  console.log(
    `  category  ${searches[0]?.category ?? "all categories"}` +
      `${searches[0]?.category ? ` ${C.dim}(--any-category to widen)${C.reset}` : ""}`,
  );
  console.log(`  freshness ${days} days (server-side max_days_old)`);
  console.log(`  today     ${readUsage("adzuna", KEY).dayRequests} used, ${remaining("adzuna", CAPS, KEY)} left\n`);

  if (dryRun) {
    console.log(`${C.cyan}DRY RUN - no API calls${C.reset}\n`);
    searches.forEach((s, i) =>
      console.log(`  ${String(i + 1).padStart(2)}. "${s.what}"${s.where ? ` within ${s.distance}km of ${s.where}` : ` (all of ${PLACE})`}`),
    );
    return;
  }

  const appId = process.env.ADZUNA_APP_ID;
  const appKey = process.env.ADZUNA_APP_KEY;
  if (!appId || !appKey) {
    console.error(`${C.red}ADZUNA_APP_ID or ADZUNA_APP_KEY is not set.${C.reset}`);
    console.error(`\nGet free credentials:`);
    console.error(`  1. https://developer.adzuna.com/signup`);
    console.error(`  2. Confirm the email, then open the dashboard - you get an app_id AND an app_key`);
    console.error(`  3. Add both to web/.env:`);
    console.error(`       ADZUNA_APP_ID="..."`);
    console.error(`       ADZUNA_APP_KEY="..."`);
    console.error(`\n${C.dim}Free tier: 250 calls a day, no card.${C.reset}`);
    process.exit(1);
  }

  const found: Candidate[] = [];
  let failures = 0;
  let limited = false;

  for (const [i, s] of searches.entries()) {
    process.stdout.write(
      `  ${C.dim}[${i + 1}/${searches.length}]${C.reset} "${s.what}"${s.where ? ` near ${s.where}` : ""} `,
    );
    recordRequest("adzuna", KEY);
    try {
      const jobs = await adzunaSearch(s, appId, appKey);
      for (const j of jobs) {
        if (noSenior && isSeniorTitle(stripHtml(j.title))) continue;
        found.push({
          title: stripHtml(j.title),
          company: j.company?.display_name ?? null,
          location: j.location?.display_name ?? null,
          applyUrl: j.redirect_url,
          source: "adzuna",
          sourceJobId: j.id,
          postedAt: j.created ?? null,
          salaryMin: j.salary_min ? Math.round(j.salary_min) : null,
          salaryMax: j.salary_max ? Math.round(j.salary_max) : null,
          salaryCurrency: CURRENCY,
          countryCode: country,
          salaryPeriod: j.salary_min || j.salary_max ? "year" : null,
          salaryRaw: salaryRaw(j),
          employmentType: employmentType(j),
          description: stripHtml(j.description),
          tags: [j.category?.label, ...(j.location?.area ?? []).slice(-2)].filter(Boolean) as string[],
          notes: [
            "description is a truncated snippet, open the posting for the full text",
            "applyUrl is an Adzuna redirect, resolve it to the real posting before import",
            ...(j.salary_is_predicted === "1" ? ["salary is an Adzuna estimate, not stated by the employer"] : []),
          ],
          foundBy: `${s.what} / ${s.where || PLACE}`,
        });
      }
      console.log(`${C.green}${jobs.length}${C.reset} results`);
      failures = 0;
      markLimited("adzuna", KEY, false);
    } catch (err) {
      failures++;
      limited = err instanceof LimitReached;
      console.log(`${C.red}failed${C.reset} ${err instanceof Error ? err.message : err}`);
      if (failures >= 3) {
        console.error(`\n${C.red}Three consecutive failures, stopping.${C.reset}`);
        break;
      }
    }
    if (remaining("adzuna", CAPS, KEY) <= 0) {
      console.warn(`\n${C.yellow}Daily cap reached, stopping here.${C.reset}`);
      break;
    }
    if (i < searches.length - 1) await sleep(RATE_LIMIT_MS);
  }

  // `failures` counts the last ones in a row, so here the run ended on them.
  const stopped = failures >= Math.min(3, searches.length);
  if (stopped && limited) markLimited("adzuna", KEY, true);
  // Nothing at all came back: say why, rather than report a search that found no jobs.
  if (stopped && !found.length) {
    console.error(limited ? `${C.red}adzuna: free allowance used up. Adzuna says the limit is reached.${C.reset}` : `${C.red}Adzuna did not answer, so nothing was searched.${C.reset}`);
    process.exit(1);
  }

  const unique = dedupe(found);
  const fresh = unique.filter((c) => (daysAgo(c.postedAt) ?? 0) <= days);

  const file = writeSourceFile("adzuna", presetName ?? label, fresh, {
    country,
    freshnessDays: days,
    searchesRun: searches.length,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${fresh.length} unique postings -> ${file}`);
  console.log(`${C.dim}Today: ${readUsage("adzuna", KEY).dayRequests} requests, ${remaining("adzuna", CAPS, KEY)} left.${C.reset}`);
  console.log(
    `${C.dim}Next: Claude triages these, opens the promising ones for the full description, ` +
      `scores them, and writes data/inbox/*.json.${C.reset}`,
  );
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
