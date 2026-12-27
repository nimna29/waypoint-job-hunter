/**
 * myjobscotland - every Scottish council, plus colleges, universities, Police
 * Scotland, the Fire and Rescue Service and a long tail of charities and housing
 * associations. Most of them advertise here and nowhere else.
 *
 * No key, no account, no cost. The search page is server-rendered HTML (the
 * site's own JavaScript only re-requests the same page), so this reads it the
 * way a browser would, politely, one request at a time:
 *
 *   /search-jobs?categories=2092,2775&page=0     25 cards a page, page is 0-indexed,
 *   /search-jobs?keyword=cyber                   categories OR together, newest first
 *   /search-jobs?location=Dundee&distance=20     geocoded radius in miles
 *
 * Each card already carries the title, employer, address, contract tags,
 * salary, closing date and the date it was added. The job page itself carries a
 * schema.org JobPosting block, so the full advert is read through `enrichOne`,
 * the same code `npm run enrich` uses on a pasted link.
 *
 * The keyword search is loose - "cyber security" matches 200-odd jobs, most of
 * them care work - so the TITLE filter matters more than the query. Nothing is
 * dropped on an eligibility gate here: the lines that decide it (driving
 * licence, apprenticeship, disclosure) are quoted into `notes` for the triage
 * step to read.
 *
 *   npm run search:myjobscotland                           # IT, all of Scotland
 *   npm run search:myjobscotland -- --preset other-tayside # Other side, 20 miles of Dundee
 *   npm run search:myjobscotland -- --preset other-scotland
 *   npm run search:myjobscotland -- --keyword "data analyst" --keyword GIS
 *   npm run search:myjobscotland -- --days 30 --no-details
 */
import { C, Candidate, all, daysAgo, dedupe, gateNotes, has, num, sleep, stripHtml, val, writeSourceFile } from "./lib";
import { enrichOne } from "./enrich";
import { titleVerdict } from "./titles";

const BASE = "https://myjobscotland.gov.uk";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36";
const LIST_DELAY_MS = 1000;
const DETAIL_DELAY_MS = num("delay", 1500);

/** The site's own category ids, read off its home page on 2026-10-02. */
const CAT = {
  it: 2092, // IT / Telecommunications
  graduate: 2775,
  logistics: 2095, // Logistics / Distribution
  trades: 2084,
  engineering: 2086, // Engineering / Construction
} as const;

/* ------------------------------------------------------------------ filters */

// The title filters live in ./titles, shared with goodmoves and Totaljobs.

/* ------------------------------------------------------------------ presets */

type Preset = {
  label: string;
  side: "IT" | "OTHER";
  categories: number[];
  keywords: string[];
  location?: string;
  distance?: number;
};

const PRESETS: Record<string, Preset> = {
  scotland: {
    label: "IT - all of Scotland: the IT and Graduate categories, then keyword passes",
    side: "IT",
    categories: [CAT.it, CAT.graduate],
    keywords: ["cyber", "software", "developer", "ICT", "digital", "data analyst", "network", "systems", "technical support", "GIS"],
  },
  "other-tayside": {
    label: "OTHER 1 - within 20 miles of Dundee: warehouse, stores, workshop, production",
    side: "OTHER",
    categories: [CAT.logistics, CAT.trades, CAT.engineering],
    keywords: ["warehouse", "stores", "workshop", "operative", "mechanic", "fitter", "production"],
    location: "Dundee",
    distance: 20,
  },
  "other-scotland": {
    label: "OTHER 2 - all of Scotland: warehouse, stores, workshop, production",
    side: "OTHER",
    categories: [CAT.logistics, CAT.trades, CAT.engineering],
    keywords: ["warehouse", "stores", "storeperson", "workshop", "operative", "mechanic", "fitter", "production", "machinist", "hydraulic"],
  },
};

const presetName = val("preset") ?? "scotland";
const preset = PRESETS[presetName];
const extraKeywords = all("keyword");
const days = num("days", 14);
const maxPages = num("max-pages", 4);
const maxDetails = num("max-details", 60);
const noDetails = has("no-details");
const noFilter = has("no-filter");
const keepSenior = has("keep-senior");

/* -------------------------------------------------------------------- fetch */

async function get(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.text();
}

const absolute = (u: string | undefined) => (!u ? null : u.startsWith("http") ? u : BASE + u);

const decode = (s: string) => stripHtml(s).replace(/\s+/g, " ").trim();

/** "28/09/2026 15:17:16" or "18/10/2026" -> ISO. */
function ukDate(s: string | undefined): string | null {
  const m = s?.match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}:00`;
}

type Card = {
  id: string;
  title: string;
  employer: string;
  address: string;
  url: string;
  externalApply: string | null;
  tags: string[];
  addedAt: string | null;
  closingAt: string | null;
  foundBy: string;
};

function parseCards(html: string, foundBy: string): { cards: Card[]; total: number } {
  const total = Number(html.match(/Showing\s*\d+\s*-\s*\d+\s*of\s*(\d+)/)?.[1] ?? 0);
  const cards: Card[] = [];
  // A card opens with its outer div and holds everything up to the next one.
  const blocks = html.split(/<div class="mjs-card border-light">/).slice(1);
  for (const b of blocks) {
    const link = b.match(/mjs-card__title[^>]*>\s*<a href="([^"]+)">([\s\S]*?)<\/a>/);
    if (!link) continue;
    const id = b.match(/data-job-id=(\d+)/)?.[1] ?? link[1].match(/-(\d+)$/)?.[1];
    if (!id) continue;
    const tagBlock = b.match(/mjs-card__description[\s\S]*?<div class="mjs-card__tags">([\s\S]*?)<\/div>/)?.[1] ?? "";
    const tags = [...tagBlock.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)].map((t) => decode(t[1]));
    const closing = tags.find((t) => /^Closing on/i.test(t));
    cards.push({
      id,
      title: decode(link[2]),
      employer: decode(b.match(/Published by\s*([\s\S]*?)<\/span>/)?.[1] ?? ""),
      address: decode(b.match(/mjs-card__description">\s*<p>([\s\S]*?)<\/p>/)?.[1] ?? ""),
      url: link[1].startsWith("http") ? link[1] : BASE + link[1],
      externalApply: absolute(b.match(/<a href="([^"]+)" class="js-apply/)?.[1]?.replace(/&amp;/g, "&")),
      tags: tags.filter((t) => t !== closing),
      addedAt: ukDate(b.match(/<span class="label" title="([^"]+)">\s*Added/)?.[1]),
      closingAt: ukDate(closing),
      foundBy,
    });
  }
  return { cards, total };
}

async function search(params: Record<string, string>, foundBy: string): Promise<Card[]> {
  const out: Card[] = [];
  for (let page = 0; page < maxPages; page++) {
    const q = new URLSearchParams({ ...params, ...(page ? { page: String(page) } : {}) });
    const { cards, total } = parseCards(await get(`${BASE}/search-jobs?${q}`), foundBy);
    out.push(...cards);
    await sleep(LIST_DELAY_MS);
    if (!cards.length || (page + 1) * 25 >= total) {
      console.log(`  ${foundBy.padEnd(34)} ${C.green}${out.length}${C.reset} of ${total}`);
      return out;
    }
  }
  console.log(`  ${foundBy.padEnd(34)} ${C.green}${out.length}${C.reset} ${C.dim}(first ${maxPages} pages - --max-pages to read more)${C.reset}`);
  return out;
}

/* ------------------------------------------------------------------ helpers */

function salary(tags: string[]) {
  const raw = tags.find((t) => /£/.test(t));
  if (!raw) return {};
  const nums = [...raw.matchAll(/£\s?([\d,]+(?:\.\d+)?)/g)].map((x) => Number(x[1].replace(/,/g, "")));
  if (!nums.length) return { salaryRaw: raw };
  const hourly = nums[0] < 200;
  return {
    salaryRaw: raw,
    salaryMin: nums[0],
    salaryMax: nums.length > 1 && nums[1] > nums[0] ? nums[1] : nums[0],
    salaryCurrency: "GBP",
    salaryPeriod: hourly ? "hour" : "year",
  };
}

const employmentType = (tags: string[]) =>
  tags.find((t) => /^(Full Time|Part Time|Full time|Part time)/.test(t))?.toUpperCase().replace(/ /g, "_") ?? null;

function keep(c: Card, side: "IT" | "OTHER"): string | null {
  if (noFilter) return null;
  // "Graduate" counts here: on this board it means a council or college graduate post.
  const verdict = titleVerdict(c.title, side, { keepSenior, graduateCounts: true });
  if (verdict) return verdict;
  const age = daysAgo(c.addedAt);
  if (age !== null && age > days) return `added more than ${days} days ago`;
  return null;
}

/* --------------------------------------------------------------------- main */

async function main() {
  if (!preset) {
    console.error(`${C.red}Unknown preset "${presetName}". Use one of:${C.reset}`);
    for (const [k, p] of Object.entries(PRESETS)) console.error(`  ${k.padEnd(16)} ${p.label}`);
    process.exit(1);
  }
  const where: Record<string, string> = preset.location
    ? { location: preset.location, distance: String(preset.distance ?? 20) }
    : {};
  console.log(`${C.bold}myjobscotland${C.reset} preset=${presetName} - ${preset.label}`);
  console.log(`${C.dim}  added in the last ${days} days${preset.location ? `, within ${preset.distance} miles of ${preset.location}` : ""}${C.reset}\n`);

  const cards: Card[] = [];
  cards.push(...(await search({ categories: preset.categories.join(","), ...where }, `categories ${preset.categories.join(",")}`)));
  for (const k of [...preset.keywords, ...extraKeywords]) {
    cards.push(...(await search({ keyword: k, ...where }, `keyword "${k}"`)));
  }

  // The first pass that found a job is the one recorded, so the category pass wins over a keyword.
  const first = new Map<string, Card>();
  for (const c of cards) if (!first.has(c.id)) first.set(c.id, c);
  const unique = [...first.values()];
  const drops: Record<string, number> = {};
  const kept = unique.filter((c) => {
    const reason = keep(c, preset.side);
    if (reason) drops[reason] = (drops[reason] ?? 0) + 1;
    return !reason;
  });

  console.log(`\n${unique.length} distinct jobs, ${kept.length} kept for the ${preset.side} side.`);
  if (!noDetails) console.log(`Reading up to ${maxDetails} adverts in full...\n`);

  const candidates: Candidate[] = [];
  let read = 0;
  for (const c of kept) {
    const base: Candidate = {
      title: c.title,
      company: c.employer || null,
      location: c.address || null,
      applyUrl: c.url,
      source: "myjobscotland",
      sourceJobId: c.id,
      postedAt: c.addedAt,
      employmentType: employmentType(c.tags),
      tags: c.tags,
      foundBy: `myjobscotland:${presetName}:${c.foundBy}`,
      ...salary(c.tags),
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
      `myjobscotland Ref #${c.id}`,
      ...(preset.side === "OTHER" ? ["TRACK: OTHER"] : []),
      ...(c.closingAt ? [`CLOSING DATE: ${c.closingAt.slice(0, 10)}`] : []),
      ...(c.externalApply
        ? [c.externalApply.startsWith(BASE)
            ? `Apply through the myjobscotland form (account needed): ${c.externalApply}`
            : `Applications are taken on the employer's own system: ${c.externalApply}`]
        : []),
      ...(c.tags.some((t) => /part time/i.test(t)) ? ["PART TIME - listed under the 2026-10-02 search expansion; say so in the report"] : []),
      ...(out.description ? [] : ["DETAIL NOT READ: score nothing from the card alone."]),
      ...(out.notes ?? []).filter((n) => !/^CLOSING DATE/.test(n)),
      ...gates,
    ];

    const flagged = gates.filter((g) => /^(CLEARANCE|RESIDENCY|NATIONALITY|APPRENTICESHIP|DRIVING)/.test(g));
    const flag = !out.description
      ? `${C.dim}not read${C.reset}`
      : flagged.length
        ? `${C.yellow}${[...new Set(flagged.map((g) => g.split(":")[0]))].join(",")}${C.reset}`
        : `${C.green}clean${C.reset}`;
    console.log(`  ${(c.employer || "?").slice(0, 28).padEnd(28)} ${c.title.slice(0, 56).padEnd(56)} ${flag}`);
    candidates.push(out);
  }

  const out = dedupe(candidates);
  const file = writeSourceFile("myjobscotland", presetName, out, {
    side: preset.side,
    days,
    distinct: unique.length,
    pagesRead: read,
    dropped: drops,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${unique.length} jobs seen, ${out.length} kept -> ${file}`);
  for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
  console.log(
    `${C.dim}Gate lines are quoted in each candidate's notes. Council IT and field roles often require a ` +
      `driving licence in one line halfway down - read them before scoring.${C.reset}`,
  );
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
