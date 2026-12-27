/**
 * jobs.ac.uk - the UK's university and research board. Every university, most
 * research institutes and a good share of colleges advertise here, and their
 * IT, digital and research software posts rarely appear on a commercial board.
 * Added 2026-10-14, from the three categories they picked:
 *
 *   /search/computer-sciences            academic: CS, AI, cyber, software engineering
 *   /search/it-services                  non-academic: university IT departments
 *   /search/web-design-and-development   non-academic: web and digital teams
 *
 * No key, no account, no cost. The search page is server-rendered HTML:
 *
 *   /search/?<facet>[0]=<slug>&locationFacet[0]=scotland&sortOrder=1&pageSize=25&startIndex=1
 *
 * 25 cards a page whatever pageSize says, startIndex is 1-based (1, 26, 51...),
 * sortOrder=1 is newest first, and facets of different kinds AND together. So
 * paging stops at the first card older than the window. On 14 October 2026:
 * 310 Computer Sciences jobs worldwide, 263 in the UK, 15 in Scotland; 59 IT
 * Services and 10 Web Design. Each card carries the title, department,
 * employer, town, salary and the date placed; the job page carries a full
 * schema.org JobPosting with the closing date, read through `enrichOne`.
 *
 * The category is the IT signal, so the title filter here only takes OUT: PhD
 * studentships, postdocs, lecturers and professors (academic posts, which ask for
 * a PhD or a teaching record), then senior, unpaid and someone-else's-job titles.
 * Research Assistant and Research Software Engineer posts stay - those do not.
 *
 *   npm run search:jobsac                    # Scotland
 *   npm run search:jobsac -- --preset uk     # the whole UK
 *   npm run search:jobsac -- --days 30 --dry-run
 */
import { C, Candidate, daysAgo, dedupe, gateNotes, has, num, sleep, val, writeSourceFile } from "./lib";
import { enrichOne } from "./enrich";
import { IT_NOT_OURS, SENIOR, UNPAID } from "./titles";

const BASE = "https://www.jobs.ac.uk";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36";
const PAGE_SIZE = 25;
const LIST_DELAY_MS = 1000;
const DETAIL_DELAY_MS = num("delay", 1500);

/** The site's own facet slugs, read off the search page on 2026-10-14. */
const CATEGORIES = [
  { facet: "academicDisciplineFacet", slug: "computer-sciences", label: "Computer Sciences" },
  { facet: "nonAcademicDisciplineFacet", slug: "it-services", label: "IT Services" },
  { facet: "nonAcademicDisciplineFacet", slug: "web-design-and-development", label: "Web Design & Development" },
] as const;

/**
 * Academic posts: a studentship is study, not a job, and the rest need a PhD or
 * a teaching record. "Research Associate" is left in - at some universities it
 * is the PhD grade and at others it is not, so the advert has to decide it.
 */
const ACADEMIC =
  /\b(Ph\.?D|DPhil|EngD|MRes|doctoral|studentships?|post-?docs?|postdoctoral|professor\w*|lecturer|reader in|readership|fellow(ship)?s?|chair in|teaching (associate|fellow)|demonstrator)\b/i;

/* ------------------------------------------------------------------ presets */

type Preset = { label: string; location: string };

const PRESETS: Record<string, Preset> = {
  scotland: { label: "IT 1 - Scotland: universities, colleges and research institutes", location: "scotland" },
  uk: { label: "IT 2 - the whole UK: universities, colleges and research institutes", location: "united-kingdom" },
};

const presetName = val("preset") ?? "scotland";
const preset = PRESETS[presetName];
const days = num("days", 14);
const maxPages = num("max-pages", 15);
const maxDetails = num("max-details", 100);
const dryRun = has("dry-run");
const keepSenior = has("keep-senior");

/* -------------------------------------------------------------------- fetch */

type Card = {
  id: string;
  path: string;
  title: string;
  department: string | null;
  employer: string | null;
  location: string | null;
  salary: string | null;
  placed: string | null;
  category: string;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "14 Oct" carries no year: it is this year, unless that would be in the future. */
function placedIso(s: string | null): string | null {
  const m = s?.match(/(\d{1,2})\s+([a-z]{3})/i);
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  if (!m || month < 0) return null;
  const now = new Date();
  let d = new Date(Date.UTC(now.getUTCFullYear(), month, Number(m[1])));
  if (d.getTime() > now.getTime() + 86_400_000) d = new Date(Date.UTC(now.getUTCFullYear() - 1, month, Number(m[1])));
  return d.toISOString().slice(0, 10);
}

const text = (html: string | undefined) =>
  html
    ?.replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&rsquo;/g, "'")
    .replace(/&pound;|�/g, "£")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim() || null;

function parseCards(html: string, category: string): Card[] {
  const out: Card[] = [];
  const blocks = html.split(/<div class="j-search-result__result[^"]*" data-advert-id="/).slice(1);
  for (const b of blocks) {
    const id = b.match(/^(\d+)/)?.[1];
    const link = b.match(/<a href="(\/job\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!id || !link) continue;
    out.push({
      id,
      path: link[1],
      title: text(link[2]) ?? "",
      department: text(b.match(/j-search-result__department">([\s\S]*?)<\/div>/)?.[1]),
      employer: text(b.match(/j-search-result__employer">([\s\S]*?)<\/div>/)?.[1]),
      location: text(b.match(/<div>\s*Location:([\s\S]*?)<\/div>/)?.[1]),
      salary: text(b.match(/<strong>Salary: <\/strong>([\s\S]*?)<\/div>/)?.[1]),
      placed: placedIso(text(b.match(/Date Placed: <\/strong>([^<]*)/)?.[1])),
      category,
    });
  }
  return out;
}

async function listing(cat: (typeof CATEGORIES)[number], startIndex: number): Promise<{ cards: Card[]; total: number | null }> {
  const q = new URLSearchParams({ sortOrder: "1", pageSize: String(PAGE_SIZE), startIndex: String(startIndex) });
  q.set(`${cat.facet}[0]`, cat.slug);
  q.set("locationFacet[0]", preset.location);
  const res = await fetch(`${BASE}/search/?${q}`, {
    headers: { "User-Agent": UA, Accept: "text/html" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} reading jobs.ac.uk ${cat.label}, startIndex ${startIndex}`);
  const html = await res.text();
  const total = html.match(/class="job-count">\s*([\d,]+)/)?.[1];
  return { cards: parseCards(html, cat.label), total: total ? Number(total.replace(/,/g, "")) : null };
}

/* --------------------------------------------------------------------- main */

function verdict(title: string): string | null {
  if (ACADEMIC.test(title)) return "academic post - a studentship, or needs a PhD or teaching record";
  if (UNPAID.test(title)) return "unpaid - volunteer or trustee";
  if (IT_NOT_OURS.test(title)) return "someone else's job (teaching, lab, marketing...)";
  if (!keepSenior && SENIOR.test(title)) return "senior, supervisory or management";
  return null;
}

async function main() {
  if (!preset) {
    console.error(`${C.red}Unknown preset "${presetName}". Use one of:${C.reset}`);
    for (const [k, p] of Object.entries(PRESETS)) console.error(`  ${k.padEnd(10)} ${p.label}`);
    process.exit(1);
  }
  console.log(`${C.bold}jobs.ac.uk${C.reset} preset=${presetName} - ${preset.label}`);
  console.log(`${C.dim}  placed in the last ${days} days, newest first${C.reset}\n`);

  const drops: Record<string, number> = {};
  const drop = (why: string) => (drops[why] = (drops[why] ?? 0) + 1);
  const seen = new Map<string, Card>();
  let listed = 0;

  for (const cat of CATEGORIES) {
    let total: number | null = null;
    let inWindow = 0;
    for (let page = 0; page < maxPages; page++) {
      const r = await listing(cat, page * PAGE_SIZE + 1);
      total ??= r.total;
      await sleep(LIST_DELAY_MS);
      let stale = false;
      for (const c of r.cards) {
        listed++;
        const age = daysAgo(c.placed);
        if (age !== null && age > days) {
          stale = true;
          continue;
        }
        inWindow++;
        // A post in two categories is one post.
        if (!seen.has(c.id)) seen.set(c.id, c);
      }
      if (stale || r.cards.length < PAGE_SIZE || (total !== null && (page + 1) * PAGE_SIZE >= total)) break;
      if (page === maxPages - 1) console.log(`${C.yellow}  ${cat.label}: stopped at ${maxPages} pages (--max-pages).${C.reset}`);
    }
    console.log(`  ${cat.label.padEnd(26)} ${String(total ?? "?").padStart(4)} live, ${inWindow} in the window`);
  }

  // Newest first across all three categories, so a --max-details cut never
  // falls on IT Services just because it is listed after Computer Sciences.
  const shortlist = [...seen.values()]
    .filter((c) => {
      const why = verdict(c.title);
      if (why) return drop(why), false;
      return true;
    })
    .sort((a, b) => (b.placed ?? "").localeCompare(a.placed ?? ""));

  console.log(`\n${seen.size} posts in the window, ${shortlist.length} pass the title filter.`);
  if (dryRun) {
    for (const c of shortlist)
      console.log(`  ${C.dim}${c.placed ?? "?"}${C.reset}  ${(c.employer ?? "?").slice(0, 30).padEnd(30)} ${c.title.slice(0, 60)}  ${C.dim}${c.location ?? ""}${C.reset}`);
    for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
    console.log(`\n${C.dim}Dry run: ${Math.min(shortlist.length, maxDetails)} adverts would be read. Nothing written.${C.reset}`);
    return;
  }
  if (shortlist.length > maxDetails) {
    console.log(`${C.yellow}Reading the newest ${maxDetails} (--max-details to read more).${C.reset}`);
  }
  console.log();

  const candidates: Candidate[] = [];
  for (const c of shortlist.slice(0, maxDetails)) {
    const base: Candidate = {
      title: c.title,
      company: c.employer,
      location: c.location,
      applyUrl: `${BASE}${c.path}`,
      source: "jobs.ac.uk",
      sourceJobId: c.id,
      postedAt: c.placed,
      salaryRaw: c.salary,
      foundBy: `jobsac:${presetName}`,
    };
    const { result, failure } = await enrichOne(base);
    await sleep(DETAIL_DELAY_MS);
    const job = result?.candidate ?? base;
    if (!result) console.log(`  ${C.red}not read${C.reset} ${c.title} - ${failure?.why}`);

    const gates = job.description ? gateNotes(job.description) : [];
    job.notes = [
      `jobs.ac.uk - ${c.category}${c.department ? `, ${c.department}` : ""}`,
      ...(/part[- ]?time/i.test(`${job.employmentType ?? ""} ${job.title}`)
        ? ["PART TIME - listed under the 2026-10-02 search expansion; say so in the report"]
        : []),
      ...(/\bresearch associate\b/i.test(job.title) ? ["RESEARCH ASSOCIATE - check whether the person specification asks for a PhD"] : []),
      ...(job.description ? [] : ["DETAIL NOT READ: score nothing from the card alone."]),
      ...(job.notes ?? []),
      ...gates,
    ];

    const flagged = gates.filter((g) => /^(CLEARANCE|RESIDENCY|NATIONALITY|APPRENTICESHIP|DRIVING)/.test(g));
    const flag = flagged.length
      ? `${C.yellow}${[...new Set(flagged.map((g) => g.split(":")[0]))].join(",")}${C.reset}`
      : `${C.green}clean${C.reset}`;
    console.log(`  ${(job.company ?? "?").slice(0, 28).padEnd(28)} ${job.title.slice(0, 56).padEnd(56)} ${flag}`);
    candidates.push(job);
  }

  const out = dedupe(candidates);
  const file = writeSourceFile("jobsac", presetName, out, {
    side: "IT",
    days,
    listed,
    inWindow: seen.size,
    shortlisted: shortlist.length,
    dropped: drops,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${seen.size} posts in the window, ${out.length} kept -> ${file}`);
  for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
  console.log(`${C.dim}Gate lines are quoted in each candidate's notes - read them before scoring.${C.reset}`);
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
