/**
 * Investor portfolio job boards - every company a venture fund has backed, on one
 * board. Added 2026-10-17 for the small-company search ("small companies, maybe
 * startups ... looking for employees and team member to their team").
 *
 * A fund's portfolio is the most reliable list of real startups there is: each
 * one has raised money, so each one is hiring with a budget. Many UK funds run
 * the board on Getro, whose page renders from a public search endpoint:
 *
 *   POST https://api.getro.com/api/v2/collections/<network id>/search/jobs
 *        { hitsPerPage, page, filters: { searchable_locations: ["United Kingdom"] } }
 *
 * It returns the title, the locations, the seniority, the funding stage, a
 * headcount band for the company, and the link to the employer's own advert
 * (Ashby, Greenhouse, Lever...), which `enrich` then reads for the full text.
 * No key, no account, no cost. The network id is in the board's own page, under
 * __NEXT_DATA__ props.pageProps.network.id.
 *
 * Getro's headcount bands, read off companies of known size on 2026-10-17:
 *   1 = 1-10, 2 = 11-50, 3 = 51-200, 4 = 201-1,000, 5 = 1,001-5,000, 6 = 5,001+
 * Band 3 and below is kept. Band 4 straddles the 250 line and is dropped.
 * The band is the company's profile as Getro last saw it, and it goes stale on an
 * acquisition: Swiftkey (Microsoft) and OPOWER (Oracle) still read 11-50 and
 * 51-200. Triage checks the employer before a job keeps its small-company tag.
 *
 *   npm run search:getro                       # every network, UK, IT, small
 *   npm run search:getro -- --network seedcamp
 *   npm run search:getro -- --all-sizes        # keep band 4 and up
 *   npm run search:getro -- --dry-run          # list, open nothing
 */
import { C, Candidate, dedupe, gateNotes, has, num, sleep, val, writeSourceFile } from "./lib";
import { enrichOne } from "./enrich";
import { titleVerdict } from "./titles";
import { sizeNote, sizeTags } from "../../src/lib/company-size";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36";

/** UK-heavy funds with a Getro board, probed 2026-10-17. Accel is large-company heavy; the band filter handles it. */
const NETWORKS = [
  { name: "Seedcamp", id: "4186", domain: "talent.seedcamp.com" },
  { name: "Kindred Capital", id: "221", domain: "jobs.kindredcapital.vc" },
  { name: "firstminute capital", id: "178", domain: "jobs.firstminute.capital" },
  { name: "MMC Ventures", id: "2303", domain: "jobs.mmc.vc" },
  { name: "Accel", id: "8672", domain: "jobs.accel.com" },
];

/** Getro ignores a larger hitsPerPage and always answers 20, newest first. */
const PAGE_SIZE = 20;
const MAX_PAGES = 50;

/**
 * Portfolio companies since bought by a large employer, whose stale Getro profile
 * still reads small and whose board now carries the buyer's adverts - every
 * "Swiftkey" role on Accel's board is a Microsoft job. Checked 2026-10-17.
 */
const ACQUIRED = /^(swiftkey|opower|tessian|code42)\b/i;

const BAND_TOP: Record<number, number> = { 1: 10, 2: 50, 3: 200, 4: 1000, 5: 5000, 6: 10000 };
const BAND_LABEL: Record<number, string> = { 1: "1-10", 2: "11-50", 3: "51-200", 4: "201-1,000", 5: "1,001-5,000", 6: "5,001+" };

const days = num("days", 14);
const maxDetails = num("max-details", 60);
const delay = num("delay", 1500);
const dryRun = has("dry-run");
const allSizes = has("all-sizes");
const keepSenior = has("keep-senior");
/** `--country Singapore`: Getro filters on the country's English name. */
const country = val("country") ?? "United Kingdom";
const only = val("network")?.toLowerCase();

/** Getro's seniority is LinkedIn's scale. Nothing above mid-senior is their level. */
const TOO_SENIOR = /^(senior|director|executive|vice_president|c_level|manager|head|principal|lead)/;

type GetroJob = {
  id: number;
  title: string;
  url: string;
  slug: string;
  created_at: number;
  locations: string[];
  searchable_locations: string[];
  seniority?: string;
  work_mode?: string;
  organization: { name: string; slug: string; head_count?: number; stage?: string; industry_tags?: string[] };
};

async function search(net: (typeof NETWORKS)[number], page: number): Promise<{ jobs: GetroJob[]; count: number }> {
  const res = await fetch(`https://api.getro.com/api/v2/collections/${net.id}/search/jobs`, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      Accept: "application/json",
      "Content-Type": "application/json",
      Origin: `https://${net.domain}`,
      Referer: `https://${net.domain}/jobs`,
    },
    body: JSON.stringify({ hitsPerPage: PAGE_SIZE, page, filters: { searchable_locations: [country] }, query: "" }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${net.name}: ${res.status} from the Getro search`);
  const body = (await res.json()) as { results: { jobs: GetroJob[]; count: number } };
  return body.results;
}

async function main() {
  const nets = NETWORKS.filter((n) => !only || n.name.toLowerCase().includes(only));
  console.log(`${C.bold}Getro portfolio boards${C.reset} - ${nets.map((n) => n.name).join(", ")}`);
  console.log(`${C.dim}  ${country}, IT, ${allSizes ? "any size" : "under 200 staff"}, posted in the last ${days} days${C.reset}\n`);

  const drops: Record<string, number> = {};
  const drop = (why: string) => (drops[why] = (drops[why] ?? 0) + 1);
  const cutoff = Date.now() / 1000 - days * 86_400;
  const shortlist: { job: GetroJob; net: string }[] = [];
  const seen = new Set<string>();

  for (const net of nets) {
    let page = 0;
    let kept = 0;
    let total = 0;
    for (;;) {
      const { jobs, count } = await search(net, page);
      total = count;
      for (const j of jobs) {
        if (j.created_at < cutoff) { drop(`posted more than ${days} days ago`); continue; }
        if (ACQUIRED.test(j.organization.name)) { drop("acquired - now part of a large employer"); continue; }
        const band = j.organization.head_count ?? 0;
        if (!allSizes && (!band || band > 3)) { drop(band ? "over 200 staff" : "headcount not stated"); continue; }
        const why = titleVerdict(j.title, "IT", { keepSenior });
        if (why) { drop(why); continue; }
        if (!keepSenior && j.seniority && TOO_SENIOR.test(j.seniority)) { drop("senior, supervisory or management"); continue; }
        // The same company sits in several funds' portfolios.
        const key = j.url.split("?")[0];
        if (seen.has(key)) { drop("on another fund's board too"); continue; }
        seen.add(key);
        shortlist.push({ job: j, net: net.name });
        kept++;
      }
      // Results come newest first, so a page that ends past the window ends the search.
      const oldest = jobs[jobs.length - 1]?.created_at ?? 0;
      if (!jobs.length || oldest < cutoff || (page + 1) * PAGE_SIZE >= count || page + 1 >= MAX_PAGES) break;
      page++;
      await sleep(300);
    }
    console.log(`  ${net.name.padEnd(22)} ${String(total).padStart(5)} roles there, ${kept} kept`);
  }

  console.log(`\n${shortlist.length} pass the date, size and title filters.`);
  if (dryRun) {
    for (const { job, net } of shortlist) {
      const band = BAND_LABEL[job.organization.head_count ?? 0] ?? "?";
      console.log(`  ${band.padStart(7)}  ${job.organization.name.slice(0, 24).padEnd(24)} ${job.title.slice(0, 56).padEnd(56)} ${C.dim}${net}${C.reset}`);
    }
    for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(6)}  ${reason}${C.reset}`);
    console.log(`\n${C.dim}Dry run: ${Math.min(shortlist.length, maxDetails)} adverts would be read. Nothing written.${C.reset}`);
    return;
  }
  console.log();

  const candidates: Candidate[] = [];
  for (const { job: j, net } of shortlist.slice(0, maxDetails)) {
    const evidence = {
      staff: BAND_TOP[j.organization.head_count ?? 0] ?? null,
      stage: j.organization.stage && j.organization.stage !== "other" ? j.organization.stage : null,
    };
    const base: Candidate = {
      title: j.title,
      company: j.organization.name,
      location: j.locations.join("; "),
      applyUrl: j.url,
      source: "getro",
      sourceJobId: String(j.id),
      postedAt: new Date(j.created_at * 1000).toISOString(),
      workMode: j.work_mode ?? null,
      foundBy: `getro:${net}`,
    };
    const { result, failure } = await enrichOne(base);
    await sleep(delay);
    const job = result?.candidate ?? base;
    const gates = job.description ? gateNotes(job.description) : [];
    job.tags = [...new Set([...(job.tags ?? []), ...sizeTags(evidence)])];
    job.notes = [
      `${sizeNote(evidence, `Getro band ${BAND_LABEL[j.organization.head_count ?? 0] ?? "?"}`)} - backed by ${net}`,
      ...(j.seniority ? [`SENIORITY (Getro): ${j.seniority}`] : []),
      ...(failure ? [`DETAIL NOT READ (${failure.why}): score nothing from the card alone.`] : []),
      ...(job.notes ?? []),
      ...gates,
    ];
    console.log(`  ${(BAND_LABEL[j.organization.head_count ?? 0] ?? "?").padStart(7)}  ${j.organization.name.slice(0, 24).padEnd(24)} ${j.title.slice(0, 50).padEnd(50)} ${failure ? `${C.red}not read${C.reset}` : `${C.green}read${C.reset}`}`);
    candidates.push(job);
  }

  const out = dedupe(candidates);
  const file = writeSourceFile("getro", only ?? "all", out, { side: "IT", days, shortlisted: shortlist.length, dropped: drops });
  console.log(`\n${C.bold}Done.${C.reset} ${out.length} kept -> ${file}`);
  for (const [reason, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(6)}  ${reason}${C.reset}`);
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
