/**
 * Totaljobs - one of the big UK commercial boards, heavy with agency adverts and
 * mid-size employers that never reach Reed's API. Added 2026-10-06, after the
 * pages that blocked every fetch in August turned out to read cleanly.
 *
 * No key, no account, no cost. A search page is server-rendered and carries its
 * results as JSON in `window.__PRELOADED_STATE__["app-unifiedResultlist"]`:
 *
 *   /jobs/<keyword-slug>/in-<place>?radius=20&postedWithin=14&page=2
 *   /jobs/<keyword-slug>?postedWithin=14                    (the whole UK)
 *
 * 25 items a page, each with title, employer, location, salary text, posted date
 * and a `section`. Only `main` items are real matches: `regional` is the search
 * widened to other towns and `semantic` is loose association - "graduate
 * software engineer" returned 14 main and 2,420 semantic on 6 October 2026. So
 * paging stops at the first page with no main item. Each kept job page has a
 * schema.org JobPosting, read through `enrichOne`.
 *
 * Two kinds of noise are dropped before anything is opened:
 *  - training providers selling a course as a job ("Trainee Software Developer -
 *    No Experience Needed ... a self-funded programme, fees apply")
 *  - the same advert reposted every week or two by an agency, which Totaljobs
 *    lists as separate jobs; the newest copy is kept.
 *
 *   npm run search:totaljobs                           # IT, all of Scotland
 *   npm run search:totaljobs -- --preset uk            # IT, entry-level, whole UK
 *   npm run search:totaljobs -- --preset other-tayside # Other side, 20 miles of Dundee
 *   npm run search:totaljobs -- --preset other-scotland
 *   npm run search:totaljobs -- --keyword "data analyst" --days 7 --dry-run
 *
 * CWJobs - Totaljobs' IT-only sister board, on the same StepStone platform, so the
 * same pages and the same JSON. Added 2026-10-08 after a probe found it open to a
 * plain fetch (Jobsite and Milkround, also StepStone, answer 403):
 *
 *   npm run search:cwjobs                              # IT, all of Scotland
 *   npm run search:cwjobs -- --preset uk               # IT, entry-level, whole UK
 */
import { C, Candidate, all, daysAgo, dedupe, gateNotes, has, num, sleep, val, writeSourceFile } from "./lib";
import { enrichOne } from "./enrich";
import { Side, ownTitleVerdict, titleVerdict } from "./titles";

const SITES = {
  totaljobs: { name: "Totaljobs", base: "https://www.totaljobs.com" },
  cwjobs: { name: "CWJobs", base: "https://www.cwjobs.co.uk" },
} as const;
type SiteId = keyof typeof SITES;
const siteId = (val("site") ?? "totaljobs") as SiteId;
const SITE = SITES[siteId];
const BASE = SITE?.base ?? SITES.totaljobs.base;
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const LIST_DELAY_MS = 1500;
const DETAIL_DELAY_MS = num("delay", 1500);

/* ------------------------------------------------------------------ presets */

type Preset = { label: string; side: Side; place: string | null; radius?: number; keywords: string[] };

const PRESETS: Record<string, Preset> = {
  scotland: {
    label: "IT 1 - all of Scotland",
    side: "IT",
    place: "scotland",
    keywords: [
      "graduate developer", "junior developer", "software developer", "software engineer", "web developer",
      "IT support", "service desk", "cyber security", "data analyst", "devops",
    ],
  },
  uk: {
    label: "IT 2 - the whole UK, entry-level titles only",
    side: "IT",
    place: null,
    keywords: [
      "graduate software engineer", "graduate developer", "junior software developer", "junior software engineer",
      "junior full stack developer", "graduate cyber security", "junior data analyst", "1st line support",
    ],
  },
  "other-tayside": {
    label: "OTHER 1 - within 20 miles of Dundee: warehouse, production, CNC, workshop",
    side: "OTHER",
    place: "dundee",
    radius: 20,
    keywords: [
      "warehouse operative", "picker packer", "production operative", "machine operator", "CNC machinist",
      "storeperson", "workshop", "hydraulic", "assembly operative",
    ],
  },
  "other-scotland": {
    label: "OTHER 2 - all of Scotland: warehouse, production, CNC, workshop",
    side: "OTHER",
    place: "scotland",
    keywords: ["warehouse operative", "production operative", "CNC machinist", "machine operator", "hydraulic", "storeperson"],
  },
};

const extraKeywords = all("keyword");
/**
 * With `--label` the run is the caller's own: only its --keyword list, in --place
 * (left out, the whole UK), within --radius miles. That is how the daily harvest
 * searches for what is in Settings > Where you search.
 */
const label = val("label")?.replace(/[^a-z0-9-]/gi, "") || null;
const presetName = label ?? val("preset") ?? "scotland";
const preset: Preset = label
  ? {
      label: `${extraKeywords.length} titles${val("place") ? ` in ${val("place")}` : ", the whole UK"}`,
      side: val("side") === "other" ? "OTHER" : "IT",
      place: val("place") ?? null,
      radius: num("radius", 0) || undefined,
      keywords: extraKeywords,
    }
  : PRESETS[presetName];
const days = num("days", 14);
const maxPages = num("max-pages", 3);
const maxDetails = num("max-details", 60);
const dryRun = has("dry-run");
const noDetails = has("no-details");
const noFilter = has("no-filter");
const keepSenior = has("keep-senior");

/* ------------------------------------------------------------------ filters */

/** A course sold as a job. Checked against the title, the snippet and the employer. */
const TRAINING =
  /no experience (needed|required)|placement programme|job programme|self[- ]funded|fees apply|course fees|job guarantee|career change programme|funded training course/i;
// Employers whose adverts may carry none of the TRAINING phrases, so only the name catches them.
const TRAINING_PROVIDERS = /\b(IT Online Learning|ITOL|Newto Training|Learning People|Career Boost|Placemently)\b/i;

/* -------------------------------------------------------------------- fetch */

type Item = {
  id: number;
  title: string;
  url: string;
  companyName: string;
  datePosted: string;
  location: string;
  salary: string;
  section: string;
  textSnippet: string;
  workFromHome: string;
};

type Card = Item & { foundBy: string };

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function searchUrl(keyword: string, page: number): string {
  const path = preset.place ? `/jobs/${slug(keyword)}/in-${slug(preset.place)}` : `/jobs/${slug(keyword)}`;
  const q = new URLSearchParams({
    ...(preset.radius ? { radius: String(preset.radius) } : {}),
    postedWithin: String(days),
    ...(page > 1 ? { page: String(page) } : {}),
  });
  return `${BASE}${path}?${q}`;
}

let listRequests = 0;

async function readPage(url: string): Promise<{ items: Item[]; pageCount: number }> {
  listRequests++;
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "en-GB,en;q=0.9" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  const html = await res.text();
  const key = 'window.__PRELOADED_STATE__["app-unifiedResultlist"]';
  const at = html.indexOf(key);
  if (at < 0) {
    // Its bot check answers 200 with a page titled "Challenge Validation".
    if (/<title>\s*Challenge/i.test(html)) throw new Error(`the site asked for a human check on ${url}`);
    throw new Error(`no result list on ${url} - the page layout has changed`);
  }
  const start = html.indexOf("=", at) + 1;
  const json = html.slice(start, html.indexOf("</script>", start)).trim().replace(/;$/, "");
  const results = JSON.parse(json).searchResults;
  return { items: results?.items ?? [], pageCount: results?.pagination?.pageCount ?? 1 };
}

async function search(keyword: string): Promise<Card[]> {
  const out: Card[] = [];
  const foundBy = `keyword "${keyword}"`;
  for (let page = 1; page <= maxPages; page++) {
    const { items, pageCount } = await readPage(searchUrl(keyword, page));
    await sleep(LIST_DELAY_MS);
    const main = items.filter((i) => i.section === "main");
    out.push(...main.map((i) => ({ ...i, foundBy })));
    // Past the real matches the list is padded with other towns and loose guesses.
    if (main.length < items.length || page >= pageCount) break;
  }
  console.log(`  ${foundBy.padEnd(38)} ${C.green}${out.length}${C.reset}`);
  return out;
}

/* ------------------------------------------------------------------ helpers */

function salary(raw: string) {
  if (!raw) return {};
  const nums = [...raw.matchAll(/£\s?([\d,]+(?:\.\d+)?)/g)].map((x) => Number(x[1].replace(/,/g, "")));
  if (!nums.length) return { salaryRaw: raw };
  const hourly = /hour/i.test(raw) || nums[0] < 200;
  return {
    salaryRaw: raw,
    salaryMin: Math.round(nums[0]),
    salaryMax: Math.round(nums.length > 1 && nums[1] > nums[0] ? nums[1] : nums[0]),
    salaryCurrency: "GBP",
    salaryPeriod: hourly ? "hour" : /day/i.test(raw) ? "day" : "year",
  };
}

function skip(c: Card): string | null {
  if (TRAINING_PROVIDERS.test(c.companyName) || TRAINING.test(`${c.title} ${c.textSnippet}`)) {
    return "training provider - a course sold as a job";
  }
  if (!noFilter) {
    const why = label ? ownTitleVerdict(c.title, extraKeywords, preset.side, { keepSenior }) : titleVerdict(c.title, preset.side, { keepSenior });
    if (why) return why;
  }
  const age = daysAgo(c.datePosted);
  if (age !== null && age > days) return `posted more than ${days} days ago`;
  return null;
}

/* --------------------------------------------------------------------- main */

async function main() {
  if (!preset) {
    console.error(`${C.red}Unknown preset "${presetName}". Use one of:${C.reset}`);
    for (const [k, p] of Object.entries(PRESETS)) console.error(`  ${k.padEnd(16)} ${p.label}`);
    process.exit(1);
  }
  if (!SITE) {
    console.error(`${C.red}Unknown site "${siteId}". Use one of: ${Object.keys(SITES).join(", ")}${C.reset}`);
    process.exit(1);
  }
  if (siteId === "cwjobs" && preset.side !== "IT") {
    console.error(`${C.red}CWJobs carries IT jobs only - run the Other presets on Totaljobs.${C.reset}`);
    process.exit(1);
  }
  const keywords = [...new Set([...preset.keywords, ...extraKeywords])];
  const where = preset.place ? `in ${preset.place}${preset.radius ? ` +${preset.radius} miles` : ""}` : "the whole UK";
  console.log(`${C.bold}${SITE.name}${C.reset} preset=${presetName} - ${preset.label}`);
  console.log(`${C.dim}  ${keywords.length} keywords, ${where}, posted in the last ${days} days, up to ${maxPages} pages each${C.reset}\n`);

  const cards: Card[] = [];
  for (const k of keywords) cards.push(...(await search(k)));

  // One row per job id (the first keyword to find it is recorded), then one per
  // advert: an agency reposting the same title for the same client every week
  // shows up as several ids, and only the newest is worth reading.
  const byId = new Map<number, Card>();
  for (const c of cards) if (!byId.has(c.id)) byId.set(c.id, c);
  const byAdvert = new Map<string, Card>();
  for (const c of byId.values()) {
    const key = `${c.title.toLowerCase().replace(/\s+/g, " ")}|${c.companyName.toLowerCase()}|${c.location.toLowerCase()}`;
    const seen = byAdvert.get(key);
    if (!seen || Date.parse(c.datePosted) > Date.parse(seen.datePosted)) byAdvert.set(key, c);
  }
  const reposts = byId.size - byAdvert.size;

  const drops: Record<string, number> = {};
  if (reposts) drops["the same advert reposted - newest copy kept"] = reposts;
  const kept = [...byAdvert.values()].filter((c) => {
    const why = skip(c);
    if (why) drops[why] = (drops[why] ?? 0) + 1;
    return !why;
  });

  console.log(`\n${byId.size} distinct jobs, ${kept.length} kept for the ${preset.side} side.`);
  if (dryRun) {
    for (const c of kept) {
      console.log(`  ${C.dim}${c.datePosted.slice(0, 10)}${C.reset}  ${c.companyName.slice(0, 28).padEnd(28)} ${c.title.slice(0, 60)}`);
    }
    for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
    console.log(`\n${C.dim}Dry run: ${noDetails ? 0 : Math.min(kept.length, maxDetails)} adverts would be read. Nothing written.${C.reset}`);
    return;
  }
  if (!noDetails) console.log(`Reading up to ${maxDetails} adverts in full...\n`);

  const candidates: Candidate[] = [];
  let read = 0;
  for (const c of kept) {
    const base: Candidate = {
      title: c.title,
      company: c.companyName || null,
      location: c.location || null,
      applyUrl: c.url.startsWith("http") ? c.url : BASE + c.url,
      source: siteId,
      sourceJobId: String(c.id),
      postedAt: c.datePosted,
      workMode: !c.workFromHome ? null : /partial|hybrid/i.test(c.workFromHome) ? "HYBRID" : "REMOTE",
      tags: [],
      foundBy: `${siteId}:${presetName}:${c.foundBy}`,
      ...salary(c.salary),
    };

    let full: Candidate | null = null;
    if (!noDetails && read < maxDetails) {
      read++;
      const { result, failure } = await enrichOne(base);
      if (result) full = result.candidate;
      else console.log(`  ${C.red}not read${C.reset} ${c.title} - ${failure?.why}`);
      await sleep(DETAIL_DELAY_MS);
    }

    const out = full ?? base;
    const gates = out.description ? gateNotes(out.description) : [];
    out.notes = [
      ...(preset.side === "OTHER" ? ["TRACK: OTHER"] : []),
      ...(/part[- ]?time/i.test(`${out.employmentType ?? ""} ${c.title}`)
        ? ["PART TIME - listed under the 2026-10-02 search expansion; say so in the report"]
        : []),
      ...(out.description ? [] : ["DETAIL NOT READ: score nothing from the card alone."]),
      ...(out.notes ?? []),
      ...gates,
    ];

    const flagged = gates.filter((g) => /^(CLEARANCE|RESIDENCY|NATIONALITY|APPRENTICESHIP|DRIVING)/.test(g));
    const flag = !out.description
      ? `${C.dim}not read${C.reset}`
      : flagged.length
        ? `${C.yellow}${[...new Set(flagged.map((g) => g.split(":")[0]))].join(",")}${C.reset}`
        : `${C.green}clean${C.reset}`;
    console.log(`  ${c.companyName.slice(0, 28).padEnd(28)} ${c.title.slice(0, 56).padEnd(56)} ${flag}`);
    candidates.push(out);
  }

  const out = dedupe(candidates);
  const file = writeSourceFile(siteId, presetName, out, {
    side: preset.side,
    days,
    distinct: byId.size,
    listRequests,
    pagesRead: read,
    dropped: drops,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${byId.size} jobs seen, ${out.length} kept -> ${file}`);
  for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
  console.log(
    `${C.dim}Most of these are agency adverts - the employer is often unnamed. Gate lines are quoted in each ` +
      `candidate's notes; read them before scoring.${C.reset}`,
  );
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
