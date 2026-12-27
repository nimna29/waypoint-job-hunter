/**
 * Gradcracker - graduate jobs and placements in STEM, including the schemes
 * that some employers post nowhere else.
 *
 * No key, no account, no cost. The search pages and each job page are plain
 * server-rendered HTML, so this reads them the way a browser would, politely,
 * one request at a time.
 *
 * Gradcracker is an ENGINEERING board first, so most of what it lists is civil,
 * structural, mechanical or finance. The filtering therefore matters more than
 * the fetching:
 *
 *   1. FIELD. A listing is kept only when its discipline line or its title names
 *      computing, software, cyber, data, AI or IT. "Graduate Engineer" alone is
 *      not enough - that is how civil engineers reach the board.
 *   2. GATES. Every kept job's full page is read and the lines that decide
 *      whether they can apply at all are copied into `notes`: security clearance,
 *      UK Security Vetting, stated residency periods, "current students only",
 *      a funded apprenticeship, and what the employer says about sponsorship.
 *      Nothing is dropped on a gate here - the triage step reads the quote and
 *      decides, because "may require clearance" and "must hold SC" are not the
 *      same sentence.
 *   3. STUDENTS ONLY. Placements and summer internships are nearly always for
 *      students going back to university, not for graduates, so those are
 *      flagged loudly rather than silently kept.
 *
 *   npm run search:gradcracker                         # Scotland, graduate jobs + placements
 *   npm run search:gradcracker -- --preset uk          # the whole UK
 *   npm run search:gradcracker -- --kind graduate      # graduate jobs only
 *   npm run search:gradcracker -- --no-details         # listings only, no job pages
 *   npm run search:gradcracker -- --no-filter          # keep every discipline
 */
import { C, Candidate, dedupe, gateNotes, has, num, sleep, stripHtml, val, writeSourceFile } from "./lib";

const BASE = "https://www.gradcracker.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36";
const RATE_LIMIT_MS = 600;
/**
 * Job pages are read far more slowly than search pages. Gradcracker sits behind
 * Cloudflare, and on 2026-09-30 a burst of about seventy page reads in a few
 * minutes earned a bot challenge (403, `cf-mitigated: challenge`) that blocked
 * every further read for a while. A challenge is a request to stop, so the run
 * stops reading pages when it sees one rather than pushing on.
 */
const DETAIL_DELAY_MS = num("delay", 3000);

const PRESETS: Record<string, string> = {
  scotland: "-in-scotland",
  uk: "",
  dundee: "-in-dundee",
  edinburgh: "-in-edinburgh",
  glasgow: "-in-glasgow",
  aberdeen: "-in-aberdeen",
};

const KINDS = {
  graduate: "engineering-graduate-jobs",
  placement: "engineering-work-placements-internships",
} as const;
type Kind = keyof typeof KINDS;

const preset = val("preset") ?? "scotland";
const kindFlag = val("kind") ?? "both";
const noDetails = has("no-details");
const noFilter = has("no-filter");
/** A ceiling on job pages read in one run, so a UK-wide sweep stays polite. */
const maxDetails = num("max-details", 60);
const maxPages = num("max-pages", 15);

/* ------------------------------------------------------------------ field */

/** Gradcracker's own discipline line - the most reliable signal it gives. */
const DISCIPLINE =
  /\b(computer science|computing|software|cyber|information technology|\bIT\b|data science|AI\b|artificial intelligence|machine learning|web development|digital)\b/i;
/** Titles that are ours even when the discipline line is broad. */
const TITLE =
  /\b(software|developer|cyber|security|data|digital|technology|IT\b|information|cloud|devops|AI\b|machine learning|systems engineer|analyst programmer|test|QA|network|infrastructure|ICT)\b/i;
/** Titles that are someone else's even when the discipline line mentions computing. */
const NOT_OURS =
  /\b(civil|structural|geotechnical|hydro|drainage|wastewater|water|modeller|quantity surveyor|mechanical|airframe|chemical|process engineer|nuclear safety|fire engineer|planner|sustainab|climate|smart building|physics|audit\b|tax\b|actuar|finance|procurement|supply chain|construction|teaching|solicitor|sales|retail|food|power systems|quantitative|risk modelling|human resources)\b/i;
/** Not a vacancy at all: events, webinars, bursaries and open days. */
const NOT_A_JOB =
  /\b(insight event|information session|open day|masterclass|careers fair|webinar|bursary|undergraduate scheme|undergraduate sponsorship|spring insight|virtual recruitment)\b/i;

/* ------------------------------------------------------------------ fetch */

class Challenged extends Error {}

async function get(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" } });
  if (res.status === 403 && res.headers.get("cf-mitigated")) {
    throw new Challenged(`Cloudflare challenge on ${url}`);
  }
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.text();
}

const decode = (s: string) => stripHtml(s).replace(/\s+/g, " ").trim();

type Card = {
  id: string;
  kind: Kind;
  title: string;
  employer: string;
  disciplines: string;
  url: string;
  fields: Record<string, string>;
};

function parseCards(html: string, kind: Kind): Card[] {
  const cards: Card[] = [];
  const re = /<article\s+wire:key="(\d+)"([\s\S]*?)<\/article>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const [, id, body] = m;
    const title = body.match(/data-mk-label="Job Title"[^>]*>([\s\S]*?)<\/a>/);
    const url = body.match(new RegExp(`href="(https://www\\.gradcracker\\.com/hub/[^"]*/${id}/[^"]*)"`));
    const employer = body.match(/alt="([^"]*)"/);
    const disc = body.match(/<h3[^>]*>([\s\S]*?)<\/h3>/);
    const fields: Record<string, string> = {};
    for (const f of body.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/g)) {
      fields[decode(f[1])] = decode(f[2]);
    }
    if (!title || !url) continue;
    cards.push({
      id,
      kind,
      title: decode(title[1]),
      employer: employer ? decode(employer[1]) : "",
      disciplines: disc ? decode(disc[1]) : "",
      url: url[1],
      fields,
    });
  }
  return cards;
}

type Detail = { description: string; sidebar: Record<string, string> };

function parseDetail(html: string): Detail {
  const sidebar: Record<string, string> = {};
  for (const f of html.matchAll(
    /<li><div class="tw-pb-1 tw-font-semibold[^"]*">([\s\S]*?)<\/div>([\s\S]*?)<\/li>/g,
  )) {
    sidebar[decode(f[1])] = decode(f[2]);
  }

  const start = html.indexOf('class="body-content"');
  if (start < 0) return { description: "", sidebar };
  const ends = ["js__apply", "Deadline</div>"]
    .map((k) => html.indexOf(k, start))
    .filter((i) => i > 0);
  let body = html.slice(start + 'class="body-content">'.length, ends.length ? Math.min(...ends) : undefined);
  // Embedded video and "hear from our graduates" panels are not the advert.
  body = body
    .replace(/<video[\s\S]*?<\/video>/g, "")
    .replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, "")
    .replace(/<div[^>]*not-body-content[\s\S]*?<\/div>\s*<\/div>/g, "")
    .replace(/<h[1-6][^>]*>/g, "\n## ")
    .replace(/<strong>|<\/strong>|<b>|<\/b>/g, "");
  const description = stripHtml(body)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^(Hear from our Graduates|Add to Shortlist|Shortlisted|Follow|Following)$/i.test(l))
    .join("\n")
    .replace(/\n## \n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { description, sidebar };
}

/* ----------------------------------------------------------------- helpers */

function salary(raw: string | undefined) {
  if (!raw) return {};
  const nums = [...raw.matchAll(/£\s?([\d,]{5,})/g)].map((x) => Number(x[1].replace(/,/g, "")));
  if (!nums.length) return { salaryRaw: raw };
  return {
    salaryRaw: raw,
    salaryMin: nums[0],
    salaryMax: nums.length > 1 && nums[1] > nums[0] ? nums[1] : nums[0],
    salaryCurrency: "GBP",
    salaryPeriod: "year",
  };
}

function workMode(location: string | undefined) {
  if (!location) return null;
  if (/remote/i.test(location)) return "REMOTE";
  if (/hybrid/i.test(location)) return "HYBRID";
  return null;
}

/* -------------------------------------------------------------------- main */

async function main() {
  const suffix = PRESETS[preset];
  if (suffix === undefined) {
    console.error(`${C.red}Unknown preset "${preset}". Use one of: ${Object.keys(PRESETS).join(", ")}${C.reset}`);
    process.exit(1);
  }
  const kinds: Kind[] = kindFlag === "both" ? ["graduate", "placement"] : [kindFlag as Kind];

  console.log(`${C.bold}Gradcracker${C.reset} preset=${preset} kinds=${kinds.join("+")}\n`);

  const cards: Card[] = [];
  for (const kind of kinds) {
    const base = `${BASE}/search/all-disciplines/${KINDS[kind]}${suffix}`;
    for (let page = 1; page <= maxPages; page++) {
      const url = page > 1 ? `${base}?page=${page}` : base;
      process.stdout.write(`  ${kind} page ${page} ... `);
      const html = await get(url);
      const found = parseCards(html, kind);
      console.log(`${C.green}${found.length}${C.reset} listings`);
      cards.push(...found);
      await sleep(RATE_LIMIT_MS);
      if (!found.length || !html.includes(`page=${page + 1}`)) break;
    }
  }

  const unique = [...new Map(cards.map((c) => [`${c.kind}:${c.id}`, c])).values()];

  const drops: Record<string, number> = {};
  const kept = unique.filter((c) => {
    if (noFilter) return true;
    const ours = DISCIPLINE.test(c.disciplines) || TITLE.test(c.title);
    const reason = !ours
      ? "not a computing discipline"
      : NOT_A_JOB.test(c.title)
        ? "an event or bursary, not a vacancy"
        : NOT_OURS.test(c.title)
          ? "wrong discipline in title"
          : null;
    if (reason) drops[reason] = (drops[reason] ?? 0) + 1;
    return !reason;
  });

  console.log(`\n${unique.length} listings, ${kept.length} in computing / cyber / data / IT.`);
  if (!noDetails) console.log(`Reading up to ${maxDetails} job pages for the full advert and its gate lines...\n`);

  const candidates: Candidate[] = [];
  let read = 0;
  let challenged = false;
  for (const c of kept) {
    let detail: Detail | null = null;
    if (!noDetails && !challenged && read < maxDetails) {
      read++;
      try {
        detail = parseDetail(await get(c.url));
      } catch (err) {
        if (err instanceof Challenged) {
          challenged = true;
          console.log(
            `  ${C.red}Cloudflare challenge - stopping page reads for this run.${C.reset} ` +
              `The rest are kept as listings with no description. Try again later with --delay 5000.`,
          );
        } else {
          console.log(`  ${C.red}failed${C.reset} ${c.title} - ${err instanceof Error ? err.message : err}`);
        }
      }
      await sleep(DETAIL_DELAY_MS);
    }

    const fields = { ...c.fields, ...(detail?.sidebar ?? {}) };
    const location = fields["Location"] ?? null;
    const gates = detail ? gateNotes(detail.description) : [];
    const notes = [
      `Gradcracker ${c.kind === "graduate" ? "graduate job" : "placement / internship"} #${c.id}`,
      `Disciplines: ${c.disciplines || "not stated"}`,
      ...Object.entries(fields)
        .filter(([k]) => ["Deadline", "Starting", "Duration", "Degree required", "Hiring Multiple Candidates"].includes(k))
        .map(([k, v]) => `${k}: ${v}`),
      ...(c.kind === "placement"
        ? ["STUDENTS-ONLY (listing type): placements and internships are normally for students returning to study - check eligibility"]
        : []),
      ...(detail ? [] : ["DETAIL NOT READ: the job page was not read, so the gates below were not checked. Do not score from the listing alone."]),
      ...gates,
    ];

    const flagged = gates.filter((g) => /^(CLEARANCE|RESIDENCY|NATIONALITY|STUDENTS-ONLY|APPRENTICESHIP|DRIVING)/.test(g));
    const flag = !detail
      ? `${C.dim}not read${C.reset}`
      : flagged.length
        ? `${C.yellow}${[...new Set(flagged.map((g) => g.split(":")[0]))].join(",")}${C.reset}`
        : `${C.green}clean${C.reset}`;
    console.log(`  ${c.employer.padEnd(28).slice(0, 28)} ${c.title.slice(0, 60).padEnd(60)} ${flag}`);

    candidates.push({
      title: c.title,
      company: c.employer || null,
      location,
      applyUrl: c.url,
      source: "gradcracker",
      sourceJobId: c.id,
      employmentType: c.kind === "graduate" ? "GRADUATE_SCHEME" : "PLACEMENT",
      workMode: workMode(location ?? undefined),
      description: detail?.description || null,
      tags: c.disciplines ? c.disciplines.replace(/\.$/, "").split(/,\s*/) : [],
      notes,
      foundBy: `gradcracker:${preset}:${c.kind}`,
      ...salary(fields["Salary"]),
    });
  }

  const out = dedupe(candidates);
  const file = writeSourceFile("gradcracker", preset, out, {
    listings: unique.length,
    computing: kept.length,
    pagesRead: read,
    challenged,
    dropped: drops,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${unique.length} listings, ${out.length} kept -> ${file}`);
  for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
  console.log(
    `${C.dim}Gate lines are quoted in each candidate's notes. Read them before scoring: ` +
      `"may require clearance" and "must hold SC" are different sentences.${C.reset}`,
  );
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
