/**
 * Employers' own careers boards - the applicant tracking systems behind them.
 *
 * Most tech employers do not run their own careers software. They rent it from
 * Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Pinpoint or Recruitee,
 * and every one of those publishes the employer's open roles as public JSON -
 * the same feed the careers page itself renders from. No key, no cost, no
 * scraping, and the full advert comes back with it.
 *
 * Added 2026-10-02, when the user asked for a deeper Scotland search ("use every
 * possible way") and pointed at Sword Group's Workable board. Sword had 106
 * vacancies there, Service Desk Analyst and Cyber Security Analyst among them.
 *
 *   npm run search:ats                         # every employer below
 *   npm run search:ats -- --company sword      # one employer (substring match)
 *   npm run search:ats -- --all                # keep non-tech and senior roles too
 *   npm run search:ats -- --uk                 # keep the whole UK, not just Scotland
 *
 * To add an employer, open its careers page and look at where "Apply" goes:
 *   boards.greenhouse.io/<slug>    jobs.lever.co/<slug>    jobs.ashbyhq.com/<slug>
 *   apply.workable.com/<slug>      jobs.smartrecruiters.com/<slug>
 *   <slug>.pinpointhq.com          <slug>.recruitee.com
 * and add { company, ats, slug } to BOARDS. Slugs were verified by probing every
 * feed on 2026-10-02; a slug that stops answering is reported, not fatal.
 */
import { C, Candidate, gateNotes, has, sleep, stripHtml, val, writeSourceFile } from "./lib";
import { type SizeEvidence, sizeNote, sizeTags } from "../../src/lib/company-size";

type Ats = "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters" | "pinpoint" | "recruitee";
/**
 * `size` feeds the small-company view (src/lib/company-size.ts). Set it only from a
 * stated source - the employer's own site, Companies House, a job board's profile -
 * and say which in a comment. Never from memory.
 */
type Board = { company: string; ats: Ats; slug: string; size?: SizeEvidence & { source: string } };

/** Employers with an office in Scotland, or a UK-remote habit, and a public feed. */
const BOARDS: Board[] = [
  { company: "Sword Group", ats: "workable", slug: "sword-group" },
  { company: "DC Thomson", ats: "workable", slug: "dcthomson" },
  { company: "FanDuel", ats: "greenhouse", slug: "fanduel" },
  { company: "Rockstar Games", ats: "greenhouse", slug: "rockstargames" },
  { company: "Abacus", ats: "greenhouse", slug: "abacus" },
  { company: "xDesign", ats: "greenhouse", slug: "xdesign" },
  { company: "SAS", ats: "greenhouse", slug: "sas" },
  { company: "Nucleus Financial", ats: "greenhouse", slug: "nucleus" },
  { company: "Bluestone", ats: "greenhouse", slug: "bluestone" },
  { company: "Cortex", ats: "greenhouse", slug: "cortex" },
  { company: "Airalo", ats: "lever", slug: "airalo" },
  { company: "Smarkets", ats: "ashby", slug: "smarkets" },
  { company: "Float", ats: "ashby", slug: "float" },
  { company: "Lendable", ats: "ashby", slug: "lendable" },
  { company: "Quantexa", ats: "ashby", slug: "quantexa" },
  { company: "The Data Lab", ats: "ashby", slug: "datalab" },
  { company: "Vertical Aerospace", ats: "ashby", slug: "vertical-aerospace" },
  { company: "Quorum", ats: "ashby", slug: "quorum" },
  { company: "FreeAgent", ats: "pinpoint", slug: "freeagent" },
  { company: "Spektrix", ats: "pinpoint", slug: "spektrix" },
  { company: "Pulsant", ats: "pinpoint", slug: "pulsant" },
  { company: "Trustonic", ats: "smartrecruiters", slug: "trustonic" },
  { company: "Adarga", ats: "recruitee", slug: "adarga" },
  // Small companies and startups - added 2026-10-17 for the small-company search.
  // Slugs probed against the live feeds that day; each feed's adverts checked to be
  // the right company (a first-word slug like "acumen" or "peak" is often someone else).
  { company: "Waracle", ats: "recruitee", slug: "waracle" },
  { company: "Ember", ats: "recruitee", slug: "ember" },
  { company: "Dexory", ats: "greenhouse", slug: "dexory" },
  { company: "Ensera Design", ats: "recruitee", slug: "kinneirdufort" },
];

const companyFilter = val("company")?.toLowerCase();
const keepAll = has("all");
const keepSenior = keepAll || has("keep-senior");
const wholeUk = has("uk");
const RATE_LIMIT_MS = 400;

const SCOTLAND =
  /scotland|edinburgh|glasgow|dundee|aberdeen|perth\b|stirling|fife|inverness|st\.? andrews|livingston|falkirk|paisley|bellshill|motherwell|hamilton|east kilbride|cumbernauld|dunfermline|kirkcaldy|glenrothes|ayr\b|kilmarnock|dumfries|elgin|westhill|lothian|lanarkshire|renfrew|angus|arbroath|montrose/i;
const UK = /united kingdom|\buk\b|england|wales|northern ireland|london|manchester|leeds|bristol|birmingham|belfast|cardiff|remote/i;
const RELEVANT =
  /\b(software|developer|engineer|cyber|security|data|digital|IT\b|infrastructure|cloud|devops|platform|network|systems|support|service desk|helpdesk|technician|analyst|technolog|AI\b|machine learning|automation|QA|test|graduate|intern|junior|trainee)\b/i;
const TOO_SENIOR = /\b(senior|snr|sr\.?|lead|principal|staff|director|head of|manager|architect|vp|vice president|chief)\b/i;
const ENTRY_HINT = /\b(graduate|junior|entry|intern|internship|trainee|associate|placement)\b/i;

type Job = {
  title: string;
  location: string;
  url: string;
  id?: string;
  posted?: string | null;
  description: string;
  employmentType?: string | null;
  workMode?: string | null;
};

/** Workable answers 429 after a burst; one patient retry is usually enough. */
async function getJson<T>(url: string, attempt = 0): Promise<T> {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 job-hunter" } });
  if (res.status === 429 && attempt < 3) {
    const wait = Number(res.headers.get("retry-after")) * 1000 || 15_000 * (attempt + 1);
    await sleep(wait);
    return getJson<T>(url, attempt + 1);
  }
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).hostname}`);
  return (await res.json()) as T;
}

const iso = (v: unknown): string | null => {
  if (v === null || v === undefined || v === "") return null;
  const t = typeof v === "number" ? v : Date.parse(String(v));
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

/* Each reader returns the same shape. Full descriptions come in the list call
   everywhere except SmartRecruiters, which needs one detail call per posting. */
async function read(b: Board): Promise<Job[]> {
  switch (b.ats) {
    case "greenhouse": {
      type G = { jobs: { id: number; title: string; absolute_url: string; updated_at?: string; first_published?: string; location?: { name?: string }; content?: string }[] };
      const d = await getJson<G>(`https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs?content=true`);
      return d.jobs.map((j) => ({
        title: j.title, location: j.location?.name ?? "", url: j.absolute_url, id: String(j.id),
        posted: iso(j.first_published ?? j.updated_at),
        // Greenhouse double-encodes the HTML in `content`.
        description: stripHtml(stripHtml(j.content ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">")),
      }));
    }
    case "lever": {
      type L = { id: string; text: string; hostedUrl: string; createdAt?: number; categories?: { location?: string; commitment?: string }; workplaceType?: string; descriptionPlain?: string; lists?: { text: string; content: string }[]; additionalPlain?: string }[];
      const d = await getJson<L>(`https://api.lever.co/v0/postings/${b.slug}?mode=json`);
      return d.map((j) => ({
        title: j.text, location: j.categories?.location ?? "", url: j.hostedUrl, id: j.id, posted: iso(j.createdAt),
        employmentType: j.categories?.commitment ?? null, workMode: j.workplaceType ?? null,
        description: [j.descriptionPlain, ...(j.lists ?? []).map((l) => `${l.text}\n${stripHtml(l.content)}`), j.additionalPlain]
          .filter(Boolean).join("\n\n"),
      }));
    }
    case "ashby": {
      type A = { jobs: { id: string; title: string; jobUrl: string; publishedAt?: string; location?: string; secondaryLocations?: { location: string }[]; employmentType?: string; workplaceType?: string; isRemote?: boolean; descriptionPlain?: string }[] };
      const d = await getJson<A>(`https://api.ashbyhq.com/posting-api/job-board/${b.slug}`);
      return d.jobs.map((j) => ({
        title: j.title, url: j.jobUrl, id: j.id, posted: iso(j.publishedAt),
        location: [j.location, ...(j.secondaryLocations ?? []).map((s) => s.location), j.isRemote ? "Remote" : ""].filter(Boolean).join("; "),
        employmentType: j.employmentType ?? null, workMode: j.workplaceType ?? null, description: j.descriptionPlain ?? "",
      }));
    }
    case "workable": {
      type W = { jobs: { title: string; shortcode: string; shortlink: string; published_on?: string; city?: string; state?: string; country?: string; telecommuting?: boolean; employment_type?: string; description?: string; locations?: { city?: string; country?: string }[] }[] };
      const d = await getJson<W>(`https://apply.workable.com/api/v1/widget/accounts/${b.slug}?details=true`);
      // Workable lists one row per office for the same advert. Merge them.
      const byCode = new Map<string, Job>();
      for (const j of d.jobs) {
        const loc = [j.city, j.country].filter(Boolean).join(", ") + (j.telecommuting ? " (remote)" : "");
        const prev = byCode.get(j.shortcode);
        if (prev) { if (loc && !prev.location.includes(loc)) prev.location += `; ${loc}`; continue; }
        byCode.set(j.shortcode, {
          title: j.title, location: loc, url: j.shortlink, id: j.shortcode, posted: iso(j.published_on),
          employmentType: j.employment_type ?? null, description: stripHtml(j.description ?? ""),
        });
      }
      return [...byCode.values()];
    }
    case "smartrecruiters": {
      type S = { content: { id: string; name: string; releasedDate?: string; location?: { city?: string; country?: string; remote?: boolean }; typeOfEmployment?: { label?: string } }[] };
      const out: Job[] = [];
      for (let offset = 0; offset < 400; offset += 100) {
        const d = await getJson<S & { totalFound: number }>(`https://api.smartrecruiters.com/v1/companies/${b.slug}/postings?limit=100&offset=${offset}`);
        for (const j of d.content) {
          out.push({
            title: j.name, id: j.id, posted: iso(j.releasedDate),
            location: [j.location?.city, j.location?.country?.toUpperCase(), j.location?.remote ? "Remote" : ""].filter(Boolean).join(", "),
            url: `https://jobs.smartrecruiters.com/${b.slug}/${j.id}`, employmentType: j.typeOfEmployment?.label ?? null, description: "",
          });
        }
        if (offset + 100 >= d.totalFound) break;
      }
      return out;
    }
    case "pinpoint": {
      type P = { data: { id: string; title: string; url: string; location?: { name?: string; city?: string }; employment_type_text?: string; workplace_type_text?: string; description?: string; key_responsibilities?: string; skills_knowledge_expertise?: string; benefits?: string; deadline_at?: string }[] };
      const d = await getJson<P>(`https://${b.slug}.pinpointhq.com/postings.json`);
      return d.data.map((j) => ({
        title: j.title, url: j.url, id: j.id, posted: null,
        location: j.location?.name ?? j.location?.city ?? "",
        employmentType: j.employment_type_text ?? null, workMode: j.workplace_type_text ?? null,
        description: stripHtml([j.description, j.key_responsibilities, j.skills_knowledge_expertise, j.benefits].filter(Boolean).join("\n")),
      }));
    }
    case "recruitee": {
      type R = { offers: { id: number; title: string; careers_url: string; published_at?: string; location?: string; city?: string; country?: string; remote?: boolean; employment_type_code?: string; description?: string; requirements?: string }[] };
      const d = await getJson<R>(`https://${b.slug}.recruitee.com/api/offers/`);
      return d.offers.map((j) => ({
        title: j.title, url: j.careers_url, id: String(j.id), posted: iso(j.published_at),
        location: [j.location ?? j.city, j.country, j.remote ? "Remote" : ""].filter(Boolean).join(", "),
        employmentType: j.employment_type_code ?? null,
        description: stripHtml([j.description, j.requirements].filter(Boolean).join("\n")),
      }));
    }
  }
}

/** SmartRecruiters is the one feed whose list carries no advert text. */
async function smartDetail(b: Board, j: Job): Promise<string> {
  type D = { jobAd?: { sections?: Record<string, { text?: string }> } };
  const d = await getJson<D>(`https://api.smartrecruiters.com/v1/companies/${b.slug}/postings/${j.id}`);
  return stripHtml(Object.values(d.jobAd?.sections ?? {}).map((s) => s.text ?? "").join("\n"));
}

async function main() {
  const boards = BOARDS.filter((b) => !companyFilter || b.company.toLowerCase().includes(companyFilter) || b.slug.includes(companyFilter));
  const candidates: Candidate[] = [];
  const drops: Record<string, number> = {};
  const drop = (why: string) => (drops[why] = (drops[why] ?? 0) + 1);

  for (const b of boards) {
    process.stdout.write(`${C.bold}${b.company.padEnd(20)}${C.reset} ${C.dim}${b.ats}/${b.slug}${C.reset} ... `);
    let jobs: Job[];
    try {
      jobs = await read(b);
    } catch (err) {
      console.log(`${C.red}failed${C.reset} ${err instanceof Error ? err.message : err}`);
      continue;
    }
    let kept = 0;
    for (const j of jobs) {
      const scot = SCOTLAND.test(j.location);
      if (!scot && !(wholeUk && UK.test(j.location))) { drop(wholeUk ? "outside the UK" : "outside Scotland"); continue; }
      if (!keepAll && !RELEVANT.test(j.title)) { drop("not a tech role"); continue; }
      if (!keepSenior && TOO_SENIOR.test(j.title) && !ENTRY_HINT.test(j.title)) { drop("too senior"); continue; }
      if (b.ats === "smartrecruiters" && j.id) {
        try { j.description = await smartDetail(b, j); } catch { /* keep the row, unread */ }
        await sleep(RATE_LIMIT_MS);
      }
      kept++;
      candidates.push({
        title: j.title,
        company: b.company,
        location: j.location || null,
        applyUrl: j.url,
        source: `ats:${b.ats}`,
        sourceJobId: j.id ?? null,
        postedAt: j.posted ?? null,
        employmentType: j.employmentType ?? null,
        workMode: j.workMode ?? null,
        description: j.description || null,
        tags: b.size ? sizeTags(b.size) : [],
        notes: [
          `${b.ats} board ${b.slug}`,
          ...(b.size ? [sizeNote(b.size, b.size.source)] : []),
          ...(scot ? [] : ["outside Scotland"]),
          ...gateNotes(j.description),
        ],
        foundBy: `ats:${b.slug}`,
      });
    }
    console.log(`${jobs.length} open, ${C.green}${kept}${C.reset} kept`);
    await sleep(RATE_LIMIT_MS);
  }

  // Not lib's dedupe: FanDuel's links differ only in ?gh_jid=, which it strips.
  const seenIds = new Set<string>();
  const out = candidates.filter((c) => {
    const k = `${c.source}:${c.sourceJobId ?? c.applyUrl}`;
    if (seenIds.has(k)) return false;
    seenIds.add(k);
    return true;
  });
  const file = writeSourceFile("ats", companyFilter ?? (wholeUk ? "uk" : "scotland"), out, { dropped: drops });
  console.log(`\n${C.bold}Done.${C.reset} ${out.length} kept -> ${file}`);
  for (const [why, n] of Object.entries(drops)) console.log(`  ${C.dim}${String(n).padStart(4)}  ${why}${C.reset}`);
  console.log(`${C.dim}Gate lines are quoted in notes. Postings carry no date on Pinpoint; read the advert.${C.reset}`);
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
