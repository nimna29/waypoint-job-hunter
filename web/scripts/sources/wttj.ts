/**
 * Welcome to the Jungle (which absorbed Otta) - a board built around startups and
 * scale-ups, where every advert carries the company's own headcount and founding
 * year. Added 2026-10-17 for the small-company search: The user asked for "small
 * companies, maybe startups ... looking for employees and team member to their
 * team".
 *
 * No key, no account, no cost. robots.txt forbids the search pages (any URL with
 * a query string) and publishes a sitemap instead, so this reads only what the
 * site asks crawlers to read:
 *
 *   /sitemaps/job-listings.N.xml.gz   ~91,000 live adverts, ~29,000 in English,
 *                                     each URL ending <title-slug>_<city>[_<id>]
 *   /en/companies/<co>/jobs/<slug>    a schema.org JobPosting, plus the company
 *                                     record with nb_employees and creation_year
 *
 * The URL is the first cut - English, a UK city, an IT title, updated inside the
 * window - and only the adverts that survive it are opened. The headcount is the
 * second cut: anything over 249 staff is dropped unless --all-sizes is passed.
 *
 *   npm run search:wttj                      # IT, UK, small companies, 14 days
 *   npm run search:wttj -- --scotland        # Scottish cities only
 *   npm run search:wttj -- --all-sizes       # keep large employers too
 *   npm run search:wttj -- --dry-run         # show the shortlist, open nothing
 */
import zlib from "zlib";
import { C, Candidate, daysAgo, dedupe, gateNotes, has, num, sleep, writeSourceFile } from "./lib";
import { fetchPage, readJobPage } from "./enrich";
import { titleVerdict } from "./titles";
import { SMALL_MAX_STAFF, sizeNote, sizeTags } from "../../src/lib/company-size";

const BASE = "https://www.welcometothejungle.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36";

const days = num("days", 14);
const maxDetails = num("max-details", 80);
/**
 * One page every 8 seconds. At 1.5 seconds, on 2026-10-17, the site served two
 * adverts and then an AWS WAF challenge (202, empty body) to every page and a 403
 * to the sitemap itself - the block outlived the run.
 */
const delay = num("delay", 8000);
const dryRun = has("dry-run");
const allSizes = has("all-sizes");
const scotlandOnly = has("scotland");
const keepSenior = has("keep-senior");

/** City slugs as WTTJ writes them. Scotland is listed first and searched first. */
const SCOTLAND = [
  "edinburgh", "glasgow", "dundee", "aberdeen", "stirling", "inverness", "perth", "st-andrews",
  "livingston", "falkirk", "paisley", "kilmarnock", "ayr", "dunfermline", "kirkcaldy", "scotland",
];
const REST_OF_UK = [
  "london", "manchester", "birmingham", "leeds", "bristol", "cambridge", "oxford", "newcastle",
  "newcastle-upon-tyne", "belfast", "cardiff", "liverpool", "sheffield", "nottingham", "brighton",
  "reading", "york", "bath", "exeter", "southampton", "leicester", "coventry", "milton-keynes",
  "guildford", "swansea", "norwich", "sunderland", "durham", "lancaster", "hull", "plymouth",
  "united-kingdom", "uk", "england", "wales", "northern-ireland",
];
const PLACES = new Set(scotlandOnly ? SCOTLAND : [...SCOTLAND, ...REST_OF_UK]);
const isScottish = (city: string) => SCOTLAND.includes(city);

type Listing = { url: string; company: string; slugTitle: string; city: string; lastmod: string | null };

async function gz(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${res.status} reading ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  // Some servers decompress for us via Content-Encoding; a plain gzip file does not.
  return buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf).toString("utf8") : buf.toString("utf8");
}

async function listings(): Promise<Listing[]> {
  // The index names the job-listing files; past the last one the site answers 403, not 404.
  const index = await gz(`${BASE}/sitemaps/index.xml.gz`);
  const files = [...index.matchAll(/<loc>([^<]*job-listings\.\d+\.xml\.gz)<\/loc>/g)].map((m) => m[1]);
  const out: Listing[] = [];
  for (const f of files) {
    const xml = await gz(f);
    for (const m of xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)) {
      const hit = m[1].match(/\/en\/companies\/([^/]+)\/jobs\/([^_/]+)_([a-z-]+)/);
      if (!hit) continue;
      out.push({ url: m[1], company: hit[1], slugTitle: hit[2].replace(/-/g, " "), city: hit[3], lastmod: m[2] ?? null });
    }
  }
  return out;
}

/**
 * The company record sits in the page's serialised state, escaped once. Anchored
 * on the company's own slug, because the page also carries "similar companies"
 * with headcounts of their own.
 */
function companyFacts(html: string, slug: string): { staff: number | null; founded: number | null } {
  const text = html.replace(/\\"/g, '"');
  const at = text.indexOf(`"website_organization":{"slug":"${slug}"`);
  const from = at >= 0 ? at : text.indexOf(`"slug":"${slug}"`);
  if (from < 0) return { staff: null, founded: null };
  const before = text.slice(Math.max(0, from - 4000), from);
  const after = text.slice(from, from + 6000);
  const staff = after.match(/"nb_employees":(\d+)/)?.[1];
  const founded = [...before.matchAll(/"creation_year":(\d{4})/g)].pop()?.[1] ?? after.match(/"creation_year":(\d{4})/)?.[1];
  return { staff: staff ? Number(staff) : null, founded: founded ? Number(founded) : null };
}

async function main() {
  console.log(`${C.bold}Welcome to the Jungle${C.reset} - ${scotlandOnly ? "Scotland" : "UK"}, IT, ${allSizes ? "any size" : `under ${SMALL_MAX_STAFF + 1} staff`}`);
  console.log(`${C.dim}  updated in the last ${days} days, read from the sitemap${C.reset}\n`);

  const all = await listings();
  const drops: Record<string, number> = {};
  const drop = (why: string) => (drops[why] = (drops[why] ?? 0) + 1);

  const shortlist = all
    .filter((l) => {
      if (!PLACES.has(l.city)) return drop("not a UK city"), false;
      const age = daysAgo(l.lastmod);
      if (age !== null && age > days) return drop(`not updated in the last ${days} days`), false;
      const why = titleVerdict(l.slugTitle, "IT", { keepSenior });
      if (why) return drop(why), false;
      return true;
    })
    // Scotland first, then newest first, so a capped run spends itself where they look first.
    .sort((a, b) => Number(isScottish(b.city)) - Number(isScottish(a.city)) || (b.lastmod ?? "").localeCompare(a.lastmod ?? ""));
  // Then one advert per company before any company's second, so the first read
  // learns each employer's headcount and a large one's other adverts cost nothing.
  const seenCo = new Map<string, number>();
  const nth = new Map(shortlist.map((l) => {
    const n = seenCo.get(l.company) ?? 0;
    seenCo.set(l.company, n + 1);
    return [l, n] as const;
  }));
  shortlist.sort((a, b) => nth.get(a)! - nth.get(b)!);

  console.log(`${all.length} English adverts, ${shortlist.length} pass the UK, date and title filters.`);
  if (dryRun) {
    for (const l of shortlist.slice(0, 200)) console.log(`  ${C.dim}${l.lastmod?.slice(0, 10) ?? "?"}${C.reset}  ${l.city.padEnd(12)} ${l.company.padEnd(24)} ${l.slugTitle}`);
    for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(6)}  ${reason}${C.reset}`);
    console.log(`\n${C.dim}Dry run: ${Math.min(shortlist.length, maxDetails)} adverts would be read. Nothing written.${C.reset}`);
    return;
  }
  if (shortlist.length > maxDetails) console.log(`${C.yellow}Reading at most ${maxDetails} adverts (--max-details to read more).${C.reset}`);
  console.log();

  const candidates: Candidate[] = [];
  const staffOf = new Map<string, number | null>();
  let reads = 0;
  for (const l of shortlist) {
    if (reads >= maxDetails) break;
    const known = staffOf.get(l.company);
    if (!allSizes && known != null && known > SMALL_MAX_STAFF) {
      drop(`over ${SMALL_MAX_STAFF} staff`);
      continue;
    }
    reads++;
    const page = await fetchPage(l.url);
    await sleep(delay);
    if (!page.ok) {
      console.log(`  ${C.red}not read${C.reset} ${l.slugTitle} - ${page.why}`);
      drop("advert could not be read");
      // A challenge means every later page gets one too. Stop, keep what was read.
      if (page.kind === "BLOCKED") {
        console.log(`${C.yellow}Blocked by the site - stopping here rather than hammering it.${C.reset}`);
        break;
      }
      continue;
    }
    const facts = companyFacts(page.html, l.company);
    staffOf.set(l.company, facts.staff);
    if (!allSizes && facts.staff != null && facts.staff > SMALL_MAX_STAFF) {
      drop(`over ${SMALL_MAX_STAFF} staff`);
      continue;
    }
    const base: Candidate = { title: "", company: null, location: null, applyUrl: l.url, source: "wttj", foundBy: "wttj:sitemap" };
    const job = readJobPage(base, page.html, page.finalUrl).candidate;
    job.title ||= l.slugTitle;
    const why = titleVerdict(job.title, "IT", { keepSenior });
    if (why) {
      drop(why);
      continue;
    }
    const age = daysAgo(job.postedAt);
    if (age !== null && age > days) {
      drop(`posted more than ${days} days ago`);
      continue;
    }

    const evidence = { staff: facts.staff, founded: facts.founded };
    const gates = job.description ? gateNotes(job.description) : [];
    job.tags = [...new Set([...(job.tags ?? []), ...sizeTags(evidence)])];
    job.notes = [
      sizeNote(evidence, "Welcome to the Jungle company profile"),
      ...(facts.staff == null ? ["SIZE UNKNOWN: check the employer before tagging it small"] : []),
      ...(job.description ? [] : ["DETAIL NOT READ: score nothing from the card alone."]),
      ...(job.notes ?? []),
      ...gates,
    ];
    const size = facts.staff == null ? "?" : String(facts.staff);
    console.log(`  ${size.padStart(4)} staff  ${(job.company ?? l.company).slice(0, 26).padEnd(26)} ${job.title.slice(0, 50).padEnd(50)} ${C.dim}${l.city}${C.reset}`);
    candidates.push(job);
  }

  const out = dedupe(candidates);
  const file = writeSourceFile("wttj", scotlandOnly ? "scotland" : "uk", out, {
    side: "IT",
    days,
    live: all.length,
    shortlisted: shortlist.length,
    dropped: drops,
  });
  console.log(`\n${C.bold}Done.${C.reset} ${out.length} kept -> ${file}`);
  for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(6)}  ${reason}${C.reset}`);
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
