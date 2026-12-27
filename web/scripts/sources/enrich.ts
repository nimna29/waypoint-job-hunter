/**
 * Open a job link and read it properly.
 *
 * Two jobs, one script:
 *
 *   1. ENRICH a source file. Brave and Adzuna hand back links and snippets, and
 *      the public-sector boards have no API at all, so the real detail only
 *      exists on the page. This walks a data/sources file and fills in what the
 *      search could not give.
 *
 *   2. CHECK a single link the user pastes. They add jobs by hand, and not every one
 *      comes with a saved PDF. Point this at the URL and it returns the title,
 *      employer, location, salary, closing date and full description, ready to
 *      score.
 *
 *        npm run enrich -- --url "https://www.jobs.ac.uk/job/DSQ698/software-engineer"
 *        npm run enrich -- --file ../data/tmp/brave-scotland-entry-....json
 *        npm run enrich -- --file ../data/sources/x.json --limit 15
 *
 * Most job sites embed a schema.org `JobPosting` block for Google Jobs, which is
 * the same structured data their own page renders from. Reading that is far more
 * reliable than scraping markup, and it is how this gets salary and closing
 * dates that no search API returned. Where there is no JobPosting block it falls
 * back to Open Graph tags and page text.
 *
 * Free: these are ordinary page fetches, no API and no key. The only real cost is
 * time, so it rate-limits itself and caps a run.
 */
import fs from "fs";
import path from "path";
import { lookup } from "dns/promises";
import { privateHost } from "../../src/lib/advert-url";
import { C, Candidate, all, has, isEntry, num, sleep, stripHtml, val, writeSourceFile } from "./lib";

/** Sites answer very differently to a bare script, so present as a real browser. */
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) " +
  "Chrome/126.0.0.0 Safari/537.36";
const RATE_LIMIT_MS = 1500; // polite: these are other people's servers, not an API
const MAX_PAGES = num("limit", 25);

/* ------------------------------------------------------------------ fetching */

/**
 * Why a page could not be read, in the same vocabulary the database uses
 * (prisma enum LinkCheck), so a failure can be stored against the job and shown
 * on the board as "needs a PDF" instead of silently leaving the row unscored.
 */
export type FailureKind = "BLOCKED" | "GONE" | "FAILED";

export type Fetched =
  | { ok: true; html: string; finalUrl: string }
  | { ok: false; why: string; kind: FailureKind };

/** Is this an address on the public web, and not one that only resolves to this computer or its network? */
async function isPublic(url: string): Promise<boolean> {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || privateHost(u.hostname)) return false;
  // A name that does not resolve is left for fetch to report.
  const found = await lookup(u.hostname, { all: true }).catch(() => []);
  return !found.some((a) => privateHost(a.address));
}

/**
 * fetch(), checking every address on the way. An advert is written by a stranger, and
 * its link may redirect: without this it could have the app read its own pages.
 */
async function fetchPublic(url: string, init: RequestInit): Promise<Response | null> {
  let at = url;
  for (let hop = 0; hop < 10; hop++) {
    if (!(await isPublic(at))) return null;
    const res = await fetch(at, { ...init, redirect: "manual" });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) return res;
    await res.body?.cancel();
    at = new URL(next, at).href;
  }
  throw new Error("too many redirects");
}

export async function fetchPage(url: string): Promise<Fetched> {
  try {
    const res = await fetchPublic(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-GB,en;q=0.9",
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res) return { ok: false, kind: "FAILED", why: "not a public web page" };
    if (res.status === 403 || res.status === 429) {
      // LinkedIn, Glassdoor and Reed's own pages sit behind Cloudflare. There is
      // no clever way past it: this is the case where the user saves a PDF instead.
      return {
        ok: false,
        kind: "BLOCKED",
        why: `blocked (${res.status}) - save the page as a PDF and upload it`,
      };
    }
    if (res.status === 404 || res.status === 410) {
      return {
        ok: false,
        kind: "GONE",
        why: `gone (${res.status}) - the posting has probably been taken down`,
      };
    }
    if (!res.ok) return { ok: false, kind: "FAILED", why: `HTTP ${res.status}` };
    // A 202 with an empty body is a bot challenge (AWS WAF answers that way), not
    // a page. Treated as success it produced 75 empty candidates on 2026-10-17.
    const html = await res.text();
    if (res.status === 202 || html.trim().length < 500) {
      return {
        ok: false,
        kind: "BLOCKED",
        why: `blocked (${res.status}, ${html.length} bytes - a bot challenge, not the page)`,
      };
    }
    return { ok: true, html, finalUrl: res.url || url };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      kind: /timeout|abort/i.test(msg) ? "BLOCKED" : "FAILED",
      why: /timeout|abort/i.test(msg) ? "timed out, the site is likely blocking" : msg,
    };
  }
}

/* ------------------------------------------------------------- JobPosting */

type Json = Record<string, unknown>;

const asText = (v: unknown): string | null =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : null;

/** JobPosting values are inconsistent: a string, an object, or an array of either. */
function firstOf(v: unknown): Json | null {
  if (Array.isArray(v)) return firstOf(v[0]);
  return v && typeof v === "object" ? (v as Json) : null;
}

function jsonLdBlocks(html: string): Json[] {
  const out: Json[] = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      // A block can be one node, a list of nodes, or an @graph wrapper.
      const nodes = Array.isArray(parsed) ? parsed : [parsed];
      for (const n of nodes) {
        if (n && typeof n === "object") {
          out.push(n as Json);
          const graph = (n as Json)["@graph"];
          if (Array.isArray(graph)) out.push(...(graph.filter((g) => g && typeof g === "object") as Json[]));
        }
      }
    } catch {
      /* a malformed block is not worth failing the whole page over */
    }
  }
  return out;
}

function findJobPosting(html: string): Json | null {
  return jsonLdBlocks(html).find((n) => String(n["@type"] ?? "").includes("JobPosting")) ?? null;
}

function salaryFrom(job: Json): Pick<Candidate, "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod" | "salaryRaw"> {
  const base = firstOf(job.baseSalary);
  const value = base ? firstOf(base.value) : null;
  if (!base && !value) return {};

  const min = Number(value?.minValue ?? value?.value ?? NaN);
  const max = Number(value?.maxValue ?? value?.value ?? NaN);
  const currency = asText(base?.currency) ?? "GBP";
  const unit = (asText(value?.unitText) ?? "").toLowerCase();
  const period = { year: "year", yearly: "year", annual: "year", hour: "hour", month: "month", week: "week", day: "day" }[unit] ?? null;

  if (!Number.isFinite(min) && !Number.isFinite(max)) return { salaryCurrency: currency };

  const sym = currency === "GBP" ? "£" : `${currency} `;
  const lo = Number.isFinite(min) ? min : max;
  const hi = Number.isFinite(max) ? max : min;
  const body = lo !== hi
    ? `${sym}${lo.toLocaleString("en-GB")} - ${sym}${hi.toLocaleString("en-GB")}`
    : `${sym}${lo.toLocaleString("en-GB")}`;

  return {
    salaryMin: Number.isFinite(min) ? Math.round(min) : null,
    salaryMax: Number.isFinite(max) ? Math.round(max) : null,
    salaryCurrency: currency,
    salaryPeriod: period,
    salaryRaw: period ? `${body} a ${period}` : body,
  };
}

function locationFrom(job: Json): string | null {
  const loc = firstOf(job.jobLocation);
  const addr = loc ? firstOf(loc.address) : null;
  if (!addr) return asText(job.jobLocationType) === "TELECOMMUTE" ? "Remote" : null;
  const parts = [addr.addressLocality, addr.addressRegion, addr.postalCode, addr.addressCountry]
    .map((p) => (typeof p === "object" && p ? asText((p as Json).name) : asText(p)))
    .filter(Boolean) as string[];
  // Some employers fill in nothing but the country. "GB" is not a location, and
  // putting it on the board would be worse than leaving it blank for triage.
  const useful = parts.filter((p) => !/^(GB|UK|GBR|United Kingdom)$/i.test(p.trim()));
  return useful.length ? useful.join(", ") : null;
}

const iso = (v: unknown): string | null => {
  const t = asText(v);
  if (!t) return null;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/* ---------------------------------------------------------------- fallback */

function metaTag(html: string, prop: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, "i");
  const m = re.exec(html) ?? new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, "i").exec(html);
  return m ? m[1].trim() : null;
}

/** Everything that is definitely not the job description. */
function readableText(html: string): string {
  const body = html
    .replace(/<(script|style|noscript|svg|nav|header|footer|form)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  return stripHtml(body).slice(0, 8000);
}

/* ----------------------------------------------------------------- enrich */

export type Result = {
  candidate: Candidate;
  method: "JobPosting" | "fallback";
  filled: string[];
};

export async function enrichOne(
  input: Candidate,
): Promise<{ result?: Result; failure?: { why: string; kind: FailureKind } }> {
  const page = await fetchPage(input.applyUrl);
  if (!page.ok) return { failure: { why: page.why, kind: page.kind } };
  const result = readJobPage(input, page.html, page.finalUrl);
  // A page drawn by its scripts arrives as a menu and "Loading...". That is no advert.
  if (result.method === "fallback" && readableText(page.html).replace(/[^\p{L}]/gu, "").length < 250) {
    return { failure: { why: "the page shows its text only in a browser - save it as a PDF and upload it", kind: "BLOCKED" } };
  }
  return { result };
}

/**
 * The parsing half of enrichOne, for a page already fetched. Split out on
 * 2026-10-17 so a scraper that needs more from the same page than the
 * JobPosting gives - Welcome to the Jungle's company headcount - reads it once.
 */
export function readJobPage(input: Candidate, html: string, finalUrl: string): Result {
  const page = { html, finalUrl };
  const job = findJobPosting(page.html);
  const out: Candidate = { ...input, applyUrl: page.finalUrl };
  const filled: string[] = [];

  const set = <K extends keyof Candidate>(key: K, value: Candidate[K], label = String(key)) => {
    // Never overwrite something the search already knew for certain.
    if (value !== null && value !== undefined && value !== "" && !out[key]) {
      out[key] = value;
      filled.push(label);
    }
  };

  if (job) {
    set("title", asText(job.title) ?? "");
    const org = firstOf(job.hiringOrganization);
    set("company", org ? asText(org.name) : null);
    set("location", locationFrom(job));
    set("postedAt", iso(job.datePosted));
    set("employmentType", Array.isArray(job.employmentType)
      ? job.employmentType.join(" / ")
      : asText(job.employmentType));

    const sal = salaryFrom(job);
    for (const [k, v] of Object.entries(sal)) set(k as keyof Candidate, v as never);

    // Twice: some employers (Superscript's Teamtailor page) entity-encode the HTML
    // inside the JobPosting, so the first pass only decodes &lt;p&gt; into <p>.
    const desc = stripHtml(stripHtml(asText(job.description) ?? ""));
    if (desc.length > (out.description?.length ?? 0)) {
      out.description = desc;
      filled.push("description");
    }

    // The closing date is the single most valuable field here: no search API
    // returns it, and missing a deadline costs them the application outright.
    const closes = iso(job.validThrough);
    if (closes) {
      out.notes = [...(out.notes ?? []), `CLOSING DATE: ${closes.slice(0, 10)}`];
      filled.push("closingAt");
    }

    return { candidate: out, method: "JobPosting", filled };
  }

  // No structured data. Take what the page will give and flag it as unverified.
  set("title", metaTag(page.html, "og:title") ?? /<title[^>]*>([^<]+)</i.exec(page.html)?.[1]?.trim() ?? "");
  set("company", metaTag(page.html, "og:site_name"));
  const text = readableText(page.html);
  if (text.length > (out.description?.length ?? 0)) {
    out.description = text;
    filled.push("description (page text, unstructured)");
  }
  out.notes = [
    ...(out.notes ?? []),
    "no JobPosting data on this page - fields below are read from page text and must be checked",
  ];
  return { candidate: out, method: "fallback", filled };
}

/* -------------------------------------------------------------------- main */

function loadInputs(): Candidate[] {
  const urls = all("url");
  if (urls.length) {
    return urls.map((u) => ({
      title: "", company: null, location: null, applyUrl: u, source: "manual",
    }));
  }

  const file = val("file");
  if (!file) {
    console.error(`${C.red}Pass --url "<link>" or --file <data/sources/....json>${C.reset}`);
    process.exit(1);
  }
  const raw = JSON.parse(fs.readFileSync(path.resolve(file), "utf8")) as { candidates?: Candidate[] };
  if (!raw.candidates?.length) {
    console.error(`${C.red}${file} has no candidates${C.reset}`);
    process.exit(1);
  }
  // From Brave, only the link: the page itself supplies the rest, and Brave's own
  // title and description may not be kept (src/lib/brave.ts).
  return raw.candidates.map((c) =>
    c.source === "brave" ? { title: "", company: null, location: null, applyUrl: c.applyUrl, source: "brave" } : c,
  );
}

async function main() {
  const inputs = loadInputs();
  const batch = inputs.slice(0, MAX_PAGES);
  const single = all("url").length === 1 && !val("file");

  console.log(`${C.bold}Enrich${C.reset} ${C.dim}(reading pages directly, no API)${C.reset}`);
  console.log(`  pages     ${batch.length}${inputs.length > batch.length ? ` of ${inputs.length} (--limit to raise)` : ""}\n`);

  const enriched: Candidate[] = [];
  const failures: { url: string; why: string }[] = [];

  for (const [i, input] of batch.entries()) {
    const label = (input.title || input.applyUrl).slice(0, 58);
    process.stdout.write(`  ${C.dim}[${i + 1}/${batch.length}]${C.reset} ${label} `);
    const { result, failure } = await enrichOne(input);
    if (failure) {
      failures.push({ url: input.applyUrl, why: failure.why });
      console.log(`${C.red}${failure.why}${C.reset}`);
    } else if (result) {
      enriched.push(result.candidate);
      const tag = result.method === "JobPosting" ? C.green : C.yellow;
      console.log(`${tag}${result.method}${C.reset} ${C.dim}+${result.filled.length} fields${C.reset}`);
    }
    if (i < batch.length - 1) await sleep(RATE_LIMIT_MS);
  }

  // A single pasted link is something they are asking about NOW, so show it here
  // rather than making them open a file.
  if (single && enriched.length === 1) {
    const c = enriched[0];
    console.log(`\n${C.bold}${c.title}${C.reset}`);
    console.log(`  company   ${c.company ?? "-"}`);
    console.log(`  location  ${c.location ?? "-"}`);
    console.log(`  salary    ${c.salaryRaw ?? "-"}`);
    console.log(`  type      ${c.employmentType ?? "-"}`);
    console.log(`  posted    ${c.postedAt?.slice(0, 10) ?? "-"}`);
    for (const n of c.notes ?? []) console.log(`  ${C.yellow}${n}${C.reset}`);
    console.log(`\n${C.dim}${(c.description ?? "").slice(0, 700)}...${C.reset}`);
  }

  const file = writeSourceFile("enriched", null, enriched, {
    enrichedFrom: val("file") ?? "pasted links",
    // A link from Brave that could not be opened is still only Brave's.
    failures: batch.some((c) => c.source === "brave") ? failures.length : failures,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${enriched.length} read, ${failures.length} failed -> ${file}`);
  if (failures.length) {
    console.log(`${C.dim}Blocked or missing pages need the PDF-upload route instead.${C.reset}`);
  }
}

// This file is both a command and a library: jobs-check-links.ts imports
// enrichOne from it, and importing must not kick off a run of its own.
if (isEntry("enrich")) {
  main().catch((e) => {
    console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
    process.exit(1);
  });
}
