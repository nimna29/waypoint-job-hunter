/**
 * goodmoves - the Scottish Council for Voluntary Organisations' jobs board.
 * Charities, housing associations and social enterprises across Scotland, a
 * good share of which advertise here and nowhere else. Added 2026-10-06.
 *
 * No key, no account, no cost. The search page renders in the browser and hands
 * a plain fetch nothing, but the site publishes a sitemap of every live vacancy:
 *
 *   /sitemap.xml          every /vacancy/<id>-<title-slug> with its lastmod date
 *   /vacancy/<id>-<slug>  a full schema.org JobPosting - title, employer,
 *                         address, salary, posted date and closing date
 *
 * So the slug is the first cut (it is the title, lower-cased), and only the
 * vacancies that survive it are opened, through `enrichOne` - the same reader
 * `npm run enrich` uses on a pasted link. The title is checked again once the
 * real one has been read, because a slug loses its capitals and "it" is also
 * an English word.
 *
 * 303 vacancies were live on 6 October 2026, nearly all care, support,
 * fundraising and admin. Expect a handful of IT, digital and data posts a week.
 *
 *   npm run search:goodmoves                           # IT, all of Scotland
 *   npm run search:goodmoves -- --preset other-tayside # Other side, Tayside and Fife
 *   npm run search:goodmoves -- --preset other-scotland
 *   npm run search:goodmoves -- --days 30 --dry-run
 */
import { C, Candidate, daysAgo, dedupe, gateNotes, has, num, sleep, val, writeSourceFile } from "./lib";
import { enrichOne } from "./enrich";
import { Side, titleVerdict } from "./titles";

const BASE = "https://goodmoves.org";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36";
const DETAIL_DELAY_MS = num("delay", 1500);

/* ------------------------------------------------------------------ presets */

/** Towns and postcodes in Tayside and Fife - on-site work is searched close to one place. */
const TAYSIDE =
  /\b(Dundee|Angus|Arbroath|Forfar|Carnoustie|Monifieth|Broughty|Kirriemuir|Montrose|Brechin|Perth|Perthshire|Kinross|Fife|St Andrews|Cupar|Glenrothes|Kirkcaldy|Leuchars|Newport-on-Tay|Tayport|Tayside|DD\d|PH\d|KY\d)\b/i;

type Preset = { label: string; side: Side; where?: RegExp };

const PRESETS: Record<string, Preset> = {
  scotland: { label: "IT - all of Scotland: IT, digital and data posts in the voluntary sector", side: "IT" },
  "other-tayside": {
    label: "OTHER 1 - Tayside and Fife: warehouse, stores, reuse, workshop, production",
    side: "OTHER",
    where: TAYSIDE,
  },
  "other-scotland": { label: "OTHER 2 - all of Scotland: warehouse, stores, reuse, workshop, production", side: "OTHER" },
};

const presetName = val("preset") ?? "scotland";
const preset = PRESETS[presetName];
const days = num("days", 14);
const maxDetails = num("max-details", 40);
const dryRun = has("dry-run");
const noFilter = has("no-filter");
const keepSenior = has("keep-senior");

/* -------------------------------------------------------------------- fetch */

type Vacancy = { id: string; slugTitle: string; url: string; lastmod: string | null };

async function sitemap(): Promise<Vacancy[]> {
  const res = await fetch(`${BASE}/sitemap.xml`, {
    headers: { "User-Agent": UA, Accept: "application/xml,text/xml" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} reading the goodmoves sitemap`);
  const xml = await res.text();
  const out: Vacancy[] = [];
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = m[1].match(/<loc>\s*([^<\s]+)\s*<\/loc>/)?.[1];
    const slug = loc?.match(/\/vacancy\/([a-z0-9]+)-([^/?#]+)$/i);
    if (!loc || !slug) continue;
    out.push({
      id: slug[1],
      slugTitle: slug[2].replace(/-/g, " "),
      url: loc,
      lastmod: m[1].match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/)?.[1] ?? null,
    });
  }
  return out;
}

/* --------------------------------------------------------------------- main */

async function main() {
  if (!preset) {
    console.error(`${C.red}Unknown preset "${presetName}". Use one of:${C.reset}`);
    for (const [k, p] of Object.entries(PRESETS)) console.error(`  ${k.padEnd(16)} ${p.label}`);
    process.exit(1);
  }
  console.log(`${C.bold}goodmoves${C.reset} preset=${presetName} - ${preset.label}`);
  console.log(`${C.dim}  updated in the last ${days} days, read from the sitemap${C.reset}\n`);

  const all = await sitemap();
  const drops: Record<string, number> = {};
  const drop = (why: string) => (drops[why] = (drops[why] ?? 0) + 1);

  const shortlist = all.filter((v) => {
    const age = daysAgo(v.lastmod);
    if (age !== null && age > days) return drop(`not updated in the last ${days} days`), false;
    const why = noFilter ? null : titleVerdict(v.slugTitle, preset.side, { keepSenior });
    if (why) return drop(why), false;
    return true;
  });

  console.log(`${all.length} live vacancies, ${shortlist.length} pass the title filter for the ${preset.side} side.`);
  if (dryRun) {
    for (const v of shortlist) console.log(`  ${C.dim}${v.lastmod ?? "?"}${C.reset}  ${v.slugTitle}`);
    for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
    console.log(`\n${C.dim}Dry run: ${Math.min(shortlist.length, maxDetails)} adverts would be read. Nothing written.${C.reset}`);
    return;
  }
  if (shortlist.length > maxDetails) {
    console.log(`${C.yellow}Reading the first ${maxDetails} (--max-details to read more).${C.reset}`);
  }
  console.log();

  const candidates: Candidate[] = [];
  for (const v of shortlist.slice(0, maxDetails)) {
    const base: Candidate = {
      title: "",
      company: null,
      location: null,
      applyUrl: v.url,
      source: "goodmoves",
      sourceJobId: v.id,
      foundBy: `goodmoves:${presetName}`,
    };
    const { result, failure } = await enrichOne(base);
    await sleep(DETAIL_DELAY_MS);
    if (!result) {
      console.log(`  ${C.red}not read${C.reset} ${v.slugTitle} - ${failure?.why}`);
      drop("advert could not be read");
      continue;
    }
    const job = result.candidate;
    job.title ||= v.slugTitle;

    // Second look, now with the real title and the real address.
    const why = noFilter ? null : titleVerdict(job.title, preset.side, { keepSenior });
    if (why) {
      drop(why);
      continue;
    }
    if (preset.where && !preset.where.test(job.location ?? "")) {
      drop("outside Tayside and Fife");
      continue;
    }
    const age = daysAgo(job.postedAt);
    if (age !== null && age > days) {
      drop(`posted more than ${days} days ago`);
      continue;
    }

    const gates = job.description ? gateNotes(job.description) : [];
    job.notes = [
      "goodmoves - voluntary sector (charity, housing association or social enterprise)",
      ...(preset.side === "OTHER" ? ["TRACK: OTHER"] : []),
      ...(/part[- ]?time/i.test(`${job.employmentType ?? ""} ${job.title}`)
        ? ["PART TIME - listed under the 2026-10-02 search expansion; say so in the report"]
        : []),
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
  const file = writeSourceFile("goodmoves", presetName, out, {
    side: preset.side,
    days,
    live: all.length,
    shortlisted: shortlist.length,
    dropped: drops,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${all.length} vacancies seen, ${out.length} kept -> ${file}`);
  for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
  console.log(`${C.dim}Gate lines are quoted in each candidate's notes - read them before scoring.${C.reset}`);
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
