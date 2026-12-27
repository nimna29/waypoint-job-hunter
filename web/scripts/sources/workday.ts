/**
 * Company Workday career sites - the vacancies an employer lists on its own site
 * and nowhere else.
 *
 * Many large employers run their careers page on Workday. Every Workday site
 * answers the same public JSON endpoints the careers page itself calls, so one
 * script covers them all with no key and no cost:
 *
 *   POST https://<host>/wday/cxs/<tenant>/<site>/jobs         the list
 *   GET  https://<host>/wday/cxs/<tenant>/<site><externalPath> one advert
 *
 * Added 2026-09-30. Many firms run a separate early-careers and experienced-hire
 * site, and a role on either may never reach a job board.
 *
 *   npm run search:workday                          # every preset employer
 *   npm run search:workday -- --preset bailliegifford
 *   npm run search:workday -- --site https://acme.wd3.myworkdayjobs.com/AcmeCareers
 *   npm run search:workday -- --all                 # keep non-tech roles too
 *
 * To add an employer, open its careers page, copy the myworkdayjobs.com address
 * it lands on, and add it to SITES below. The site name is the last path segment.
 */
import { C, Candidate, dedupe, gateNotes, has, sleep, stripHtml, val, writeSourceFile } from "./lib";

/**
 * `search` narrows a global employer's site to its Scottish offices. Workday's
 * own search box matches location text as well as titles, so "Edinburgh" on a
 * 2,000-advert site returns the few dozen that matter instead of 100 pages.
 */
type Site = { company: string; url: string; search?: string[] };

/** One entry per careers site. An employer often has two: experienced and early careers. */
const SITES: Record<string, Site[]> = {
  bailliegifford: [
    { company: "Baillie Gifford", url: "https://bailliegifford.wd3.myworkdayjobs.com/BaillieGiffordCareers" },
    { company: "Baillie Gifford", url: "https://bailliegifford.wd3.myworkdayjobs.com/BaillieGiffordEarlyCareers" },
  ],
  /* Scottish employers found on Workday on 2026-10-02, when the user asked for a
     deeper Scotland search. Big global sites are narrowed to the Scottish cities. */
  lloyds: [{ company: "Lloyds Banking Group", url: "https://lbg.wd3.myworkdayjobs.com/LBG_Careers", search: ["Edinburgh", "Glasgow"] }],
  abrdn: [{ company: "abrdn", url: "https://abrdn.wd3.myworkdayjobs.com/abrdn" }],
  fnz: [{ company: "FNZ", url: "https://fnz.wd3.myworkdayjobs.com/fnz_careers", search: ["Edinburgh", "Glasgow"] }],
  statestreet: [{ company: "State Street", url: "https://statestreet.wd1.myworkdayjobs.com/Global", search: ["Edinburgh"] }],
  morganstanley: [{ company: "Morgan Stanley", url: "https://ms.wd5.myworkdayjobs.com/External", search: ["Glasgow"] }],
  blackrock: [{ company: "BlackRock", url: "https://blackrock.wd1.myworkdayjobs.com/BlackRock_Professional", search: ["Edinburgh"] }],
  motorola: [{ company: "Motorola Solutions", url: "https://motorolasolutions.wd5.myworkdayjobs.com/Careers", search: ["Glasgow", "Edinburgh"] }],
  accenture: [{ company: "Accenture", url: "https://accenture.wd103.myworkdayjobs.com/AccentureCareers", search: ["Edinburgh", "Glasgow"] }],
  diageo: [{ company: "Diageo", url: "https://diageo.wd3.myworkdayjobs.com/Diageo_Careers", search: ["Edinburgh", "Glasgow"] }],
};

const RATE_LIMIT_MS = 700;
const PAGE = 20;

const preset = val("preset");
const siteFlag = val("site");
const keepAll = has("all");
const keepSenior = keepAll || has("keep-senior");

/** Our field: software, security, data, IT. Matched on the title. */
const RELEVANT =
  /\b(software|developer|engineer|cyber|security|information risk|technology risk|data|digital|IT\b|infrastructure|cloud|devops|platform|network|systems|support|analyst|technolog|AI\b|machine learning|automation|QA|test)\b/i;
const TOO_SENIOR = /\b(senior|lead|principal|staff|director|head of|manager|architect|vp|vice president|chief)\b/i;
const ENTRY_HINT = /\b(graduate|junior|entry|intern|internship|trainee|associate)\b/i;

function parseSite(url: string) {
  const u = new URL(url);
  const tenant = u.hostname.split(".")[0];
  const site = u.pathname.split("/").filter(Boolean).pop();
  if (!site) throw new Error(`No site name in ${url} - expected https://<tenant>.wdN.myworkdayjobs.com/<Site>`);
  return { origin: u.origin, tenant, site };
}

type Posting = { title: string; externalPath: string; locationsText?: string; postedOn?: string };

async function list(s: Site): Promise<Posting[]> {
  const out: Posting[] = [];
  const seen = new Set<string>();
  for (const searchText of s.search ?? [""]) {
    for (const p of await listOne(s, searchText)) {
      if (!seen.has(p.externalPath)) {
        seen.add(p.externalPath);
        out.push(p);
      }
    }
  }
  return out;
}

async function listOne(s: Site, searchText: string): Promise<Posting[]> {
  const { origin, tenant, site } = parseSite(s.url);
  const out: Posting[] = [];
  for (let offset = 0; offset < 500; offset += PAGE) {
    const res = await fetch(`${origin}/wday/cxs/${tenant}/${site}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ appliedFacets: {}, limit: PAGE, offset, searchText }),
    });
    if (!res.ok) throw new Error(`${res.status} listing ${s.url}`);
    const data = (await res.json()) as { total?: number; jobPostings?: Posting[] };
    const batch = data.jobPostings ?? [];
    out.push(...batch);
    await sleep(RATE_LIMIT_MS);
    if (batch.length < PAGE || out.length >= (data.total ?? 0)) break;
  }
  return out;
}

type Info = {
  title: string;
  jobDescription: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  timeType?: string;
  externalUrl: string;
  jobReqId?: string;
  country?: { descriptor?: string };
};

async function detail(s: Site, p: Posting): Promise<Info> {
  const { origin, tenant, site } = parseSite(s.url);
  const res = await fetch(`${origin}/wday/cxs/${tenant}/${site}${p.externalPath}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`${res.status} reading ${p.title}`);
  return ((await res.json()) as { jobPostingInfo: Info }).jobPostingInfo;
}

const iso = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toISOString() : null);

async function main() {
  const sites: Site[] = siteFlag
    ? [{ company: val("company") ?? parseSite(siteFlag).tenant, url: siteFlag }]
    : preset
      ? (SITES[preset] ?? [])
      : Object.values(SITES).flat();
  if (!sites.length) {
    console.error(`${C.red}Unknown preset "${preset}". Use one of: ${Object.keys(SITES).join(", ")}${C.reset}`);
    process.exit(1);
  }

  const candidates: Candidate[] = [];
  const drops: Record<string, number> = {};
  const drop = (why: string) => (drops[why] = (drops[why] ?? 0) + 1);

  for (const s of sites) {
    process.stdout.write(`${C.bold}${s.company}${C.reset} ${C.dim}${s.url}${C.reset} ... `);
    let postings: Posting[];
    try {
      postings = await list(s);
    } catch (err) {
      console.log(`${C.red}failed${C.reset} ${err instanceof Error ? err.message : err}`);
      continue;
    }
    console.log(`${postings.length} open`);

    for (const p of postings) {
      if (!keepAll && !RELEVANT.test(p.title)) {
        drop("not a tech role");
        continue;
      }
      if (!keepSenior && TOO_SENIOR.test(p.title) && !ENTRY_HINT.test(p.title)) {
        drop("too senior");
        continue;
      }
      let info: Info;
      try {
        info = await detail(s, p);
      } catch (err) {
        console.log(`  ${C.red}failed${C.reset} ${p.title} - ${err instanceof Error ? err.message : err}`);
        continue;
      }
      await sleep(RATE_LIMIT_MS);

      const description = stripHtml(info.jobDescription);
      const gates = gateNotes(description);
      const closing = iso(info.endDate);
      console.log(
        `  ${info.title.slice(0, 60).padEnd(60)} ${info.location ?? ""}` +
          (closing ? ` ${C.dim}closes ${closing.slice(0, 10)}${C.reset}` : "") +
          (gates.some((g) => /^(CLEARANCE|RESIDENCY|NATIONALITY|STUDENTS-ONLY|APPRENTICESHIP|DRIVING)/.test(g))
            ? ` ${C.yellow}gate lines${C.reset}`
            : ""),
      );

      candidates.push({
        title: info.title,
        company: s.company,
        location: [info.location, info.country?.descriptor].filter(Boolean).join(", ") || null,
        applyUrl: info.externalUrl,
        source: "workday",
        sourceJobId: info.jobReqId ?? null,
        postedAt: iso(info.startDate),
        employmentType: /intern/i.test(info.title) ? "INTERNSHIP" : /programme|graduate/i.test(info.title) ? "GRADUATE_SCHEME" : null,
        description,
        notes: [
          `Workday site ${s.url}`,
          ...(closing ? [`Closing date: ${closing.slice(0, 10)}`] : []),
          ...(info.timeType ? [`Time type: ${info.timeType}`] : []),
          ...gates,
        ],
        foundBy: `workday:${preset ?? "all"}`,
      });
    }
  }

  const out = dedupe(candidates);
  const file = writeSourceFile("workday", preset ?? (siteFlag ? "custom" : "all"), out, { dropped: drops });
  console.log(`\n${C.bold}Done.${C.reset} ${out.length} kept -> ${file}`);
  for (const [why, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${why}${C.reset}`);
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
