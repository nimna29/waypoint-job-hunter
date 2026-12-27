/**
 * GRB - Graduate Recruitment Bureau (grb.uk.com). A graduate board and a
 * graduate recruitment agency in one: graduate schemes, "experienced graduate"
 * roles and graduate internships across the UK. Added 2026-10-08.
 *
 * No key, no account, no cost, and robots.txt only fences off /wp-admin/. The
 * site is WordPress, and it publishes its jobs through the standard REST API:
 *
 *   /wp-json/wp/v2/grb_job?after=<iso>   every job posted since a date, newest first,
 *                                        with its type, industry, course and location
 *                                        as class names (grb_job_industry-it ...)
 *   /graduate-jobs/<slug>-<id>/          a full schema.org JobPosting - employer,
 *                                        address, salary, posted date
 *
 * So the listing is the first cut (job type, IT tagging, location, title), and
 * only what survives it is opened through `enrichOne` - the same reader
 * `npm run enrich` uses on a pasted link.
 *
 * What to expect, measured 2026-10-08: 65 jobs in 14 days, 26 tagged IT, NONE in
 * Scotland, 40 of the 65 Renishaw schemes in Gloucestershire and South Wales and
 * most of the rest in London. A UK-wide graduate source, not a Scottish one.
 * Adverts GRB places for its own clients often hide the employer ("Graduate
 * Software Engineer, Surrey") - the gates still have to be read before scoring.
 *
 *   npm run search:grb                          # IT, whole UK plus remote, 14 days
 *   npm run search:grb -- --preset scotland     # Scotland only
 *   npm run search:grb -- --days 30 --dry-run
 */
import { C, Candidate, daysAgo, dedupe, gateNotes, has, num, sleep, val, writeSourceFile } from "./lib";
import { enrichOne } from "./enrich";
import { titleVerdict } from "./titles";

const BASE = "https://www.grb.uk.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36";
const DETAIL_DELAY_MS = num("delay", 1500);

/* ------------------------------------------------------------------ presets */

const SCOTLAND =
  /\b(Scotland|Edinburgh|Glasgow|Aberdeen|Dundee|Stirling|Inverness|Perth|Fife|Livingston|Paisley|Falkirk|Lanarkshire|Ayrshire|Lothian|EH\d|G\d|AB\d|DD\d|FK\d|KY\d|IV\d|PH\d|ML\d|PA\d|KA\d)\b/i;

/**
 * Outside the UK, as GRB names places. Kept only when the job is remote (rule 5).
 * The Channel Islands and the Isle of Man are not the UK for immigration: they
 * run their own work permits, so a UK visa may not cover them.
 */
const NOT_UK =
  /\b(new[- ]york|usa|united[- ]states|warsaw|poland|paris|france|germany|berlin|munich|dublin|ireland|amsterdam|netherlands|spain|madrid|barcelona|singapore|hong[- ]kong|dubai|guernsey|jersey|st[- ]peter[- ]port|isle[- ]of[- ]man)\b/i;

type Preset = { label: string; where?: RegExp };

const PRESETS: Record<string, Preset> = {
  uk: { label: "IT - the whole UK plus remote: graduate schemes, experienced graduate roles, graduate internships" },
  scotland: { label: "IT - Scotland only (rare on GRB: 4 jobs ever tagged Scotland, 18 Glasgow, 8 Edinburgh)", where: SCOTLAND },
};

/**
 * Job types worth reading. Apprenticeships are left out; so are placements,
 * student jobs and work experience, which are for people still enrolled.
 */
const TYPES = ["graduate-jobs", "experienced-graduate-jobs", "internships"];

const presetName = val("preset") ?? "uk";
const preset = PRESETS[presetName];
const days = num("days", 14);
const maxDetails = num("max-details", 40);
const dryRun = has("dry-run");
const noFilter = has("no-filter");
const keepSenior = has("keep-senior");

/* -------------------------------------------------------------------- fetch */

type Listing = { id: number; date: string; link: string; title: string; classes: string[] };

const decode = (s: string) =>
  s
    .replace(/&#8211;|&#8212;/g, "-")
    .replace(/&#8217;|&#8216;/g, "'")
    .replace(/&amp;|&#038;/g, "&")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));

async function listings(since: Date): Promise<Listing[]> {
  const out: Listing[] = [];
  for (let page = 1; page <= 10; page++) {
    const url =
      `${BASE}/wp-json/wp/v2/grb_job?per_page=100&page=${page}` +
      `&after=${since.toISOString().slice(0, 19)}&_fields=id,date,link,title,class_list`;
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} reading the GRB jobs feed`);
    const batch = (await res.json()) as { id: number; date: string; link: string; title: { rendered: string }; class_list: string[] }[];
    for (const j of batch) {
      out.push({ id: j.id, date: j.date, link: j.link, title: decode(j.title.rendered), classes: j.class_list ?? [] });
    }
    if (page >= Number(res.headers.get("x-wp-totalpages") ?? 1)) break;
    await sleep(500);
  }
  return out;
}

const terms = (l: Listing, tax: string) =>
  l.classes.filter((c) => c.startsWith(`grb_job_${tax}-`)).map((c) => c.slice(`grb_job_${tax}-`.length));

/* --------------------------------------------------------------------- main */

async function main() {
  if (!preset) {
    console.error(`${C.red}Unknown preset "${presetName}". Use one of:${C.reset}`);
    for (const [k, p] of Object.entries(PRESETS)) console.error(`  ${k.padEnd(10)} ${p.label}`);
    process.exit(1);
  }
  console.log(`${C.bold}GRB${C.reset} preset=${presetName} - ${preset.label}`);
  console.log(`${C.dim}  posted in the last ${days} days, read from the WordPress jobs feed${C.reset}\n`);

  const all = await listings(new Date(Date.now() - days * 86_400_000));
  const drops: Record<string, number> = {};
  const drop = (why: string) => (drops[why] = (drops[why] ?? 0) + 1);

  const shortlist = all.filter((l) => {
    const types = terms(l, "type");
    if (!types.some((t) => TYPES.includes(t))) return drop(`${types.join("/") || "untyped"} - students or apprentices only`), false;
    const places = terms(l, "location").join(" ");
    const remote = /remote/.test(places) || /\bremote\b/i.test(l.title);
    if (!remote && NOT_UK.test(`${places} ${l.link}`)) return drop("outside the UK and not remote"), false;
    if (noFilter) return true;
    // GRB tags a role's industry and the courses it suits. A role tagged IT can
    // carry a plain graduate title ("Graduate Consultant"), so "graduate" counts there.
    const taggedIT = [...terms(l, "industry"), ...terms(l, "course")].includes("it");
    const why = titleVerdict(l.title, "IT", { keepSenior, graduateCounts: taggedIT });
    if (why) return drop(why), false;
    return true;
  });

  console.log(`${all.length} jobs posted, ${shortlist.length} pass the job type, place and title filters.`);
  if (dryRun) {
    for (const l of shortlist) console.log(`  ${C.dim}${l.date.slice(0, 10)}${C.reset}  ${l.title.padEnd(60)} ${C.dim}${terms(l, "location").join(", ")}${C.reset}`);
    for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
    console.log(`\n${C.dim}Dry run: ${Math.min(shortlist.length, maxDetails)} adverts would be read. Nothing written.${C.reset}`);
    return;
  }
  if (shortlist.length > maxDetails) {
    console.log(`${C.yellow}Reading the first ${maxDetails} (--max-details to read more).${C.reset}`);
  }
  console.log();

  const candidates: Candidate[] = [];
  for (const l of shortlist.slice(0, maxDetails)) {
    const base: Candidate = {
      title: "",
      company: null,
      location: null,
      applyUrl: l.link,
      source: "grb",
      sourceJobId: String(l.id),
      postedAt: l.date,
      foundBy: `grb:${presetName}`,
    };
    const { result, failure } = await enrichOne(base);
    await sleep(DETAIL_DELAY_MS);
    if (!result) {
      console.log(`  ${C.red}not read${C.reset} ${l.title} - ${failure?.why}`);
      drop("advert could not be read");
      continue;
    }
    const job = result.candidate;
    // The JobPosting title keeps its HTML entities ("Cloud &amp; Platform").
    job.title = job.title ? decode(job.title) : l.title;
    job.location ||= terms(l, "location").join(", ") || null;

    if (preset.where && !preset.where.test(job.location ?? "")) {
      drop("outside Scotland");
      continue;
    }
    const age = daysAgo(job.postedAt);
    if (age !== null && age > days) {
      drop(`posted more than ${days} days ago`);
      continue;
    }

    const gates = job.description ? gateNotes(job.description) : [];
    const types = terms(l, "type");
    job.tags = [...(job.tags ?? []), ...types, ...terms(l, "industry").map((t) => `industry:${t}`)];
    job.notes = [
      "GRB (Graduate Recruitment Bureau) - graduate board and agency",
      ...(types.includes("internships") ? ["INTERNSHIP - check the length and that it is open to graduates, not only students"] : []),
      ...(/^(the grb team|grb|graduate recruitment bureau)$/i.test(job.company ?? "")
        ? ["EMPLOYER HIDDEN - GRB is recruiting for an unnamed client; the gates cannot be checked against the employer"]
        : /recruit/i.test(job.company ?? "")
          ? [`AGENCY - ${job.company} is recruiting for a client; the employer may be named only in the description`]
          : []),
      ...(job.description ? [] : ["DETAIL NOT READ: score nothing from the card alone."]),
      ...(job.notes ?? []),
      ...gates,
    ];

    const flagged = gates.filter((g) => /^(CLEARANCE|RESIDENCY|NATIONALITY|APPRENTICESHIP|DRIVING|STUDENTS-ONLY)/.test(g));
    const flag = flagged.length
      ? `${C.yellow}${[...new Set(flagged.map((g) => g.split(":")[0]))].join(",")}${C.reset}`
      : `${C.green}clean${C.reset}`;
    console.log(`  ${(job.company ?? "?").slice(0, 28).padEnd(28)} ${job.title.slice(0, 56).padEnd(56)} ${flag}`);
    candidates.push(job);
  }

  const out = dedupe(candidates);
  const file = writeSourceFile("grb", presetName, out, {
    side: "IT",
    days,
    posted: all.length,
    shortlisted: shortlist.length,
    dropped: drops,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${all.length} jobs seen, ${out.length} kept -> ${file}`);
  for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
  console.log(`${C.dim}Gate lines are quoted in each candidate's notes - read them before scoring.${C.reset}`);
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
