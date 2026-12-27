/**
 * Reed.co.uk source.
 *
 * Reed is the biggest UK job board and, unlike Brave, its API returns structured
 * job records - title, employer, location, salary, description, a direct link to
 * the posting. That makes it the best DATA source in this repo: candidates come
 * out close to import-ready and only need triage and scoring.
 *
 *   npm run search:reed -- --preset scotland-entry
 *   npm run search:reed -- --preset uk-grad-schemes --days 7
 *   npm run search:reed -- --keywords "junior developer" --location Dundee
 *   npm run search:reed -- --preset scotland-entry --dry-run    # spend nothing
 *   npm run search:reed -- --status                             # ledger only
 *
 * Cost: the jobseeker API is free with a registered key. There is no published
 * rate limit, so the caps below are politeness rather than billing protection -
 * one request a second, 60 per run, 400 a day.
 */
import {
  C, Caps, Candidate, LimitReached, all, applyBudget, daysAgo, dedupe, has, keyPrint, markLimited, num,
  printBudget, readUsage, recordRequest, remaining, saysLimit, sleep, stripHtml, val, writeSourceFile,
} from "./lib";
import { isSeniorTitle } from "./titles";

const API = "https://www.reed.co.uk/api/1.0";
const RATE_LIMIT_MS = 1100;
const CAPS: Caps = { perRun: 60, perDay: 400 };
/** The limits are counted for the key this run was given (web/.env, or the default in the app). */
const KEY = keyPrint(process.env.REED_API_KEY?.trim());

/* ------------------------------------------------------------------ presets */

/*
 * The OTHER side of the search - the backup plan, added 2026-10-01: warehouse
 * work, production lines, and CNC, lathe and hydraulic hose work. See
 * profile/other-jobs-profile.md for why each term is here.
 */
const OTHER_KEYWORDS = [
  "warehouse operative", "warehouse assistant", "picker packer", "parcel sorter",
  "goods in operative", "production operative", "assembly operative", "machine operator",
  "CNC operator", "CNC machinist", "lathe operator", "trainee machinist",
  "hydraulic hose", "workshop assistant",
];
/** Skilled trades only. Worth a move for; a picker packer job is not. */
const TRADES_KEYWORDS = [
  "CNC operator", "trainee CNC", "CNC machinist", "lathe operator", "trainee machinist",
  "hydraulic hose technician", "hose assembly", "workshop technician",
];

type Preset = {
  label: string;
  keywords: string[];
  locations: string[];
  /** Reed's own graduate filter, worth setting where the whole preset is graduate-level. */
  graduate?: boolean;
  distance?: number;
  /** Reed's own part-time filter. Also available ad hoc as --part-time. */
  partTime?: boolean;
};

/**
 * The presets follow the search order the user asked for: all of Scotland first,
 * then all of the UK, and remote-outside-the-UK is handled by boards.ts.
 *
 * Searching the whole region in one call beats a list of cities. Reed accepts
 * `locationName=Scotland` directly, and one Scotland-wide search for "junior
 * developer" returned 40 postings against 17 for Dundee - while also reaching
 * Inverness, Ayr and Dumfries, which no city list here had covered.
 */
const PRESETS: Record<string, Preset> = {
  scotland: {
    label: "TIER 1 - all of Scotland, entry level",
    keywords: [
      "graduate software engineer", "graduate developer", "junior developer",
      "junior software engineer", "trainee software developer", "software developer apprentice",
      "entry level developer", "graduate scheme software", "junior data analyst",
      "junior QA tester", "IT technician", "first line support", "junior IT support",
    ],
    locations: ["Scotland"],
    distance: 0,
  },
  uk: {
    label: "TIER 2 - the whole UK, entry level",
    keywords: [
      "graduate software engineer", "graduate developer", "junior developer",
      "junior software engineer", "trainee software developer", "software developer apprentice",
      "entry level developer", "graduate scheme software", "junior data analyst",
      "junior QA tester", "IT technician", "first line support", "junior IT support",
    ],
    locations: [""],
    distance: 0,
  },
  "scotland-cities": {
    label: "Scotland by city - a deeper second pass, not a replacement for `scotland`",
    keywords: [
      "graduate software engineer", "graduate developer", "junior developer",
      "junior software engineer", "trainee software developer", "software developer apprentice",
    ],
    locations: ["Dundee", "Edinburgh", "Glasgow", "Perth", "Aberdeen", "Stirling", "Inverness"],
    distance: 20,
  },
  "scotland-it": {
    label: "Scotland-wide, broader IT and technical",
    keywords: [
      "IT technician", "service desk analyst", "1st line support",
      "junior systems administrator", "junior QA tester", "junior data analyst",
    ],
    locations: ["Scotland"],
    distance: 0,
  },
  "uk-security": {
    label: "UK, entry-level cyber security",
    keywords: [
      "graduate cyber security", "junior security analyst", "SOC analyst",
      "information security graduate",
    ],
    locations: ["Scotland", ""],
    distance: 0,
  },
  "uk-grad-schemes": {
    label: "UK graduate schemes and placements",
    keywords: [
      "graduate scheme technology", "graduate software engineer",
      "technology graduate programme", "industrial placement software",
    ],
    locations: ["Scotland", ""],
    graduate: true,
    distance: 0,
  },
  /* ---- the Other side. Tayside first: this is on-site shift work, so it is
     searched close to one place before the whole region. ---- */
  "other-tayside": {
    label: "OTHER 1 - within 25 miles of Dundee: warehouse, production, CNC, workshop",
    keywords: OTHER_KEYWORDS,
    locations: ["Dundee"],
    distance: 25,
  },
  "other-scotland": {
    label: "OTHER 2 - all of Scotland: warehouse, production, CNC, workshop",
    keywords: OTHER_KEYWORDS,
    locations: ["Scotland"],
    distance: 0,
  },
  "other-trades-uk": {
    label: "OTHER 3 - the whole UK, skilled trades only (CNC, lathe, hydraulic hose)",
    keywords: TRADES_KEYWORDS,
    locations: [""],
    distance: 0,
  },
  /*
   * Added 2026-10-02: employers who say they sponsor a visa - an EXPANSION of
   * the targets, never a replacement. Reed's keyword search covers the full advert,
   * so "visa sponsorship" finds adverts that state it anywhere in the text.
   * Every hit still has to be read: "no sponsorship" matches as well.
   */
  "uk-sponsorship": {
    label: "UK, entry-level IT roles whose advert mentions visa sponsorship",
    keywords: [
      "visa sponsorship graduate developer", "visa sponsorship junior developer",
      "visa sponsorship software engineer graduate", "visa sponsorship IT support",
      "visa sponsorship data analyst", "visa sponsorship cyber security",
      "skilled worker visa developer", "sponsorship available graduate",
    ],
    locations: ["Scotland", ""],
    distance: 0,
  },
  /* Part-time IT, 2026-10-02 - the same expansion. Reed's own partTime filter. */
  "it-part-time": {
    label: "Part-time IT roles - Scotland, then the UK",
    keywords: [
      "IT support", "IT technician", "service desk", "developer",
      "software engineer", "data analyst", "web developer", "cyber security",
    ],
    locations: ["Scotland", ""],
    distance: 0,
    partTime: true,
  },
  "uk-remote": {
    label: "UK-wide remote, entry level",
    keywords: [
      "junior developer remote", "graduate developer remote",
      "junior software engineer remote",
    ],
    locations: ["London", "Manchester", "Edinburgh"],
    distance: 100,
  },
};

/* --------------------------------------------------------------------- args */

const dryRun = has("dry-run");
const statusOnly = has("status");
const presetName = val("preset");
/** Leave out titles that say senior, lead, manager and the like. */
const noSenior = has("no-senior");
/** Names the output file of a --keywords run; the daily harvest passes one per pass. */
const label = val("label")?.replace(/[^a-z0-9-]/gi, "") || null;
const days = num("days", 14);
/** How many postings get their full description fetched. Each one is a request. */
const detailCount = num("details", 20);

type Search = {
  keywords: string; location: string; graduate: boolean; distance: number; partTime: boolean;
};

function buildSearches(): Search[] {
  const kw = all("keywords");
  const loc = all("location");
  if (kw.length) {
    const locations = loc.length ? loc : [""];
    return kw.flatMap((k) =>
      locations.map((l) => ({
        keywords: k, location: l, graduate: has("graduate"), distance: num("distance", 20),
        partTime: has("part-time"),
      })),
    );
  }

  if (!presetName || !PRESETS[presetName]) {
    console.error(`${C.red}Pass --preset <name> or --keywords "..."${C.reset}`);
    console.error(`\nAvailable presets:`);
    for (const [k, p] of Object.entries(PRESETS)) {
      console.error(`  ${C.cyan}${k.padEnd(18)}${C.reset} ${p.label}`);
    }
    process.exit(1);
  }

  const p = PRESETS[presetName];
  return p.keywords.flatMap((k) =>
    p.locations.map((l) => ({
      keywords: k,
      location: l,
      graduate: p.graduate ?? false,
      distance: p.distance ?? 20,
      partTime: (p.partTime ?? false) || has("part-time"),
    })),
  );
}

/* ------------------------------------------------------------------- client */

type ReedJob = {
  jobId: number;
  employerName: string;
  jobTitle: string;
  locationName: string;
  minimumSalary: number | null;
  maximumSalary: number | null;
  currency: string | null;
  date: string;             // dd/MM/yyyy
  expirationDate: string;   // dd/MM/yyyy
  jobDescription: string;
  jobUrl: string;
  applications: number;
};

type ReedDetail = ReedJob & {
  jobDescription: string;
  salaryType: string | null;
  contractType: string | null;
  fullTime: boolean;
  partTime: boolean;
  externalUrl: string | null;
};

function authHeader(apiKey: string) {
  return `Basic ${Buffer.from(`${apiKey}:`).toString("base64")}`;
}

/** Reed dates are dd/MM/yyyy, which Date.parse reads as MM/dd/yyyy if you let it. */
function parseReedDate(d: string | null | undefined): string | null {
  if (!d) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d.trim());
  if (!m) return null;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00.000Z`).toISOString();
}

async function reedGet<T>(pathname: string, params: Record<string, string>, apiKey: string): Promise<T> {
  const url = new URL(`${API}${pathname}`);
  for (const [k, v] of Object.entries(params)) if (v !== "") url.searchParams.set(k, v);

  const res = await fetch(url, {
    headers: { Authorization: authHeader(apiKey), Accept: "application/json" },
  });

  const body = res.ok ? "" : await res.text();
  if (!res.ok && saysLimit(res.status, body)) throw new LimitReached(`Reed says the limit is reached (${res.status}).`);
  if (res.status === 401 || res.status === 403) {
    throw new Error(
      "Reed rejected the API key (401/403). Check REED_API_KEY in web/.env and that the key is " +
        "activated at reed.co.uk/developers",
    );
  }
  if (!res.ok) throw new Error(`Reed returned ${res.status}: ${body.slice(0, 200)}`);
  return (await res.json()) as T;
}

/* -------------------------------------------------------------------- money */

/**
 * Reed's search endpoint gives salary numbers but not the period, so a "35" is
 * as likely to be an hourly rate as a typo. Anything that cannot be an annual
 * UK salary is left unlabelled for the triage step rather than guessed at.
 */
function salaryPeriod(min: number | null, max: number | null, salaryType?: string | null): string | null {
  if (salaryType) {
    // Reed says "Annum", "Hour", "Day". Normalised so the text reads "a year".
    const t = salaryType.toLowerCase().replace(/^per\s+/, "").trim();
    return { annum: "year", annually: "year", yearly: "year", hourly: "hour", daily: "day" }[t] ?? t;
  }
  const v = min ?? max;
  if (v === null) return null;
  if (v >= 10_000) return "year";
  return null;
}

function salaryRaw(min: number | null, max: number | null, currency: string | null, period: string | null) {
  if (min === null && max === null) return null;
  const sym = currency === "GBP" || !currency ? "£" : `${currency} `;
  const body = min !== null && max !== null && min !== max
    ? `${sym}${min.toLocaleString("en-GB")} - ${sym}${max.toLocaleString("en-GB")}`
    : `${sym}${(min ?? max)!.toLocaleString("en-GB")}`;
  return period ? `${body} a ${period}` : body;
}

/* --------------------------------------------------------------------- main */

async function main() {
  if (statusOnly) {
    printBudget("reed", CAPS, "free API, these caps are politeness not billing", KEY);
    return;
  }

  const planned = buildSearches();
  const searches = applyBudget("reed", CAPS, planned, dryRun, KEY);

  console.log(`${C.bold}Reed${C.reset} ${C.dim}(${presetName ?? "custom"})${C.reset}`);
  console.log(`  searches  ${searches.length}`);
  console.log(`  freshness ${days} days (filtered client-side, Reed has no date filter)`);
  console.log(`  details   up to ${detailCount} full descriptions, 1 request each`);
  console.log(`  today     ${readUsage("reed", KEY).dayRequests} used, ${remaining("reed", CAPS, KEY)} left\n`);

  if (dryRun) {
    console.log(`${C.cyan}DRY RUN - no API calls${C.reset}\n`);
    searches.forEach((s, i) =>
      console.log(
        `  ${String(i + 1).padStart(2)}. "${s.keywords}"${s.location ? ` in ${s.location}` : ""}` +
          `${s.graduate ? " [graduate]" : ""}${s.partTime ? " [part time]" : ""}`,
      ),
    );
    return;
  }

  const apiKey = process.env.REED_API_KEY;
  if (!apiKey) {
    console.error(`${C.red}REED_API_KEY is not set.${C.reset}`);
    console.error(`\nGet a free key:`);
    console.error(`  1. https://www.reed.co.uk/developers/jobseeker  -> "Register for an API key"`);
    console.error(`  2. Sign in with a reed.co.uk account, the key is issued immediately`);
    console.error(`  3. Add to web/.env:  REED_API_KEY="your-key"`);
    console.error(`\n${C.dim}It is free, there is no card and no paid tier.${C.reset}`);
    process.exit(1);
  }

  const found: Candidate[] = [];
  let stale = 0;
  let senior = 0;
  let failures = 0;
  let limited = false;

  for (const [i, s] of searches.entries()) {
    process.stdout.write(
      `  ${C.dim}[${i + 1}/${searches.length}]${C.reset} "${s.keywords}"` +
        `${s.location ? ` in ${s.location}` : ""} `,
    );
    recordRequest("reed", KEY);
    try {
      const data = await reedGet<{ results: ReedJob[]; totalResults: number }>(
        "/search",
        {
          keywords: s.keywords,
          locationName: s.location,
          // A radius only makes sense around a town. distance 0 means "omit",
          // which is what a whole-region or whole-UK search needs.
          distanceFromLocation: s.distance > 0 ? String(s.distance) : "",
          resultsToTake: "100",
          ...(s.graduate ? { graduate: "true" } : {}),
          ...(s.partTime ? { partTime: "true" } : {}),
        },
        apiKey,
      );

      let kept = 0;
      for (const j of data.results ?? []) {
        // Before the date check, so no detail request is spent on a title that will not be kept.
        if (noSenior && isSeniorTitle(j.jobTitle)) {
          senior++;
          continue;
        }
        const postedAt = parseReedDate(j.date);
        const age = daysAgo(postedAt);
        if (age !== null && age > days) {
          stale++;
          continue;
        }
        const period = salaryPeriod(j.minimumSalary, j.maximumSalary);
        found.push({
          title: j.jobTitle,
          company: j.employerName,
          location: j.locationName,
          applyUrl: j.jobUrl,
          source: "reed",
          sourceJobId: String(j.jobId),
          postedAt,
          salaryMin: j.minimumSalary ?? null,
          salaryMax: j.maximumSalary ?? null,
          salaryCurrency: j.currency ?? "GBP",
          salaryPeriod: period,
          salaryRaw: salaryRaw(j.minimumSalary, j.maximumSalary, j.currency, period),
          description: stripHtml(j.jobDescription),
          notes: [
            `${j.applications ?? 0} applications so far`,
            ...(period === null && (j.minimumSalary || j.maximumSalary)
              ? ["salary period unknown, check the posting before quoting it"]
              : []),
          ],
          foundBy: `${s.keywords} / ${s.location || "UK"}`,
        });
        kept++;
      }
      console.log(`${C.green}${data.results?.length ?? 0}${C.reset} results, ${C.green}${kept}${C.reset} in window`);
      failures = 0;
      markLimited("reed", KEY, false);
    } catch (err) {
      failures++;
      limited = err instanceof LimitReached;
      console.log(`${C.red}failed${C.reset} ${err instanceof Error ? err.message : err}`);
      if (failures >= 3) {
        console.error(`\n${C.red}Three consecutive failures, stopping.${C.reset}`);
        break;
      }
    }
    if (remaining("reed", CAPS, KEY) <= 0) {
      console.warn(`\n${C.yellow}Daily cap reached, stopping here.${C.reset}`);
      break;
    }
    if (i < searches.length - 1) await sleep(RATE_LIMIT_MS);
  }

  // `failures` counts the last ones in a row, so here the run ended on them.
  const stopped = failures >= Math.min(3, searches.length);
  if (stopped && limited) markLimited("reed", KEY, true);
  // Nothing at all came back: say why, rather than report a search that found no jobs.
  if (stopped && !found.length) {
    console.error(limited ? `${C.red}reed: free allowance used up. Reed says the limit is reached.${C.reset}` : `${C.red}Reed did not answer, so nothing was searched.${C.reset}`);
    process.exit(1);
  }

  const unique = dedupe(found);

  /**
   * Search descriptions are truncated to a couple of hundred characters, which
   * is not enough to score against. The full text is fetched for the most
   * promising ones only, newest first, because each fetch is another request.
   */
  const forDetail = unique
    .slice()
    .sort((a, b) => (b.postedAt ?? "").localeCompare(a.postedAt ?? ""))
    .slice(0, Math.min(detailCount, remaining("reed", CAPS, KEY)));

  if (forDetail.length) {
    console.log(`\n${C.dim}Fetching ${forDetail.length} full descriptions...${C.reset}`);
    for (const c of forDetail) {
      recordRequest("reed", KEY);
      try {
        const d = await reedGet<ReedDetail>(`/jobs/${c.sourceJobId}`, {}, apiKey);
        c.description = stripHtml(d.jobDescription) || c.description;
        const period = salaryPeriod(c.salaryMin ?? null, c.salaryMax ?? null, d.salaryType);
        if (period) {
          c.salaryPeriod = period;
          c.salaryRaw = salaryRaw(c.salaryMin ?? null, c.salaryMax ?? null, c.salaryCurrency ?? "GBP", period);
        }
        c.employmentType = d.contractType
          ? `${d.contractType}${d.partTime && !d.fullTime ? " / part time" : ""}`
          : c.employmentType ?? null;
        // Reed's own URL always works; externalUrl is the employer's ATS when there is one.
        if (d.externalUrl) c.notes = [...(c.notes ?? []), `employer ATS: ${d.externalUrl}`];
      } catch (err) {
        c.notes = [...(c.notes ?? []), `detail fetch failed: ${err instanceof Error ? err.message : err}`];
      }
      if (remaining("reed", CAPS, KEY) <= 0) break;
      await sleep(RATE_LIMIT_MS);
    }
  }

  const file = writeSourceFile("reed", presetName ?? label, unique, {
    freshnessDays: days,
    searchesRun: searches.length,
    droppedAsStale: stale,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${unique.length} unique postings -> ${file}`);
  console.log(`${C.dim}${stale} dropped as older than ${days} days${senior ? `, ${senior} as senior` : ""}.${C.reset}`);
  console.log(`${C.dim}Today: ${readUsage("reed", KEY).dayRequests} requests, ${remaining("reed", CAPS, KEY)} left.${C.reset}`);
  console.log(
    `${C.dim}Next: Claude triages these, scores them against the rubric, and writes ` +
      `data/inbox/*.json for import.${C.reset}`,
  );
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
