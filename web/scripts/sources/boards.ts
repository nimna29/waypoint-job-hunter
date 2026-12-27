/**
 * Free remote job boards: Remotive, RemoteOK, Arbeitnow and Himalayas.
 *
 * No key, no account, no cost - four public JSON endpoints, one request each.
 * The catch is relevance. These boards are dominated by senior roles that are
 * open only to people already authorised to work in the United States, which is
 * no use to someone who works from another country. So the filtering matters more
 * than the fetching:
 *
 *   1. ELIGIBILITY. A posting restricted to the US, Canada, India, LATAM or
 *      similar is dropped outright. Only postings open worldwide, to
 *      the home country (--home) or to a region it is in survive.
 *   2. LEVEL. Senior, lead, principal, staff, director and head-of roles go, as
 *      do roles asking for 5+ years. This is an entry-level search.
 *   3. FIELD. Software, data, security, QA and IT support only.
 *
 * Everything that survives is worldwide-remote, so per the project rules it is
 * only worth importing at a fit of 6.0 or above.
 *
 *   npm run search:boards
 *   npm run search:boards -- --days 7
 *   npm run search:boards -- --no-filter      # see everything that was dropped
 */
import { C, Candidate, daysAgo, dedupe, has, num, sleep, stripHtml, val, writeSourceFile } from "./lib";
import { countryName, regionWords } from "../../src/lib/countries";

const UA = "job-hunter/1.0 (personal job search)";
const RATE_LIMIT_MS = 800;

const days = num("days", 14);
const noFilter = has("no-filter");
/** Keep postings whose location restriction is a place name rather than "worldwide". */
const loose = has("loose");
const keepSenior = has("keep-senior");

/* ----------------------------------------------------------- eligibility */

/** `--home US`: the country they work from, from Settings > Where you search. The UK when not given. */
const home = (val("home") ?? "GB").toUpperCase();

/**
 * Phrases that mean "you may work from anywhere, or at least from here". Matched
 * against each board's location-restriction field. "Here" is the home country's
 * names and the regions it is part of (src/lib/countries.ts).
 */
const ELIGIBLE = ["worldwide", "anywhere", "global", "remote", ...regionWords(home)];

/** Restrictions worth naming when a posting is dropped, less any that include home. */
const INELIGIBLE = [
  "united states", "usa", "u.s.", "us only", "canada", "india", "latam",
  "latin america", "australia", "new zealand", "singapore", "philippines",
  "brazil", "mexico", "argentina", "nigeria", "kenya", "south africa",
  "japan", "china", "germany only", "poland", "ukraine", "pakistan", "united kingdom", "europe",
].filter((r) => !ELIGIBLE.includes(r));

function eligible(restriction: string): { ok: boolean; why: string } {
  const r = restriction.toLowerCase().trim();
  if (!r) return { ok: true, why: "no location restriction stated" };

  const hits = ELIGIBLE.filter((e) => new RegExp(`\\b${e.replace(/\./g, "\\.")}\\b`).test(r));
  if (hits.length) return { ok: true, why: `open to ${hits[0]}` };

  const blocked = INELIGIBLE.filter((e) => r.includes(e));
  if (blocked.length) return { ok: false, why: `restricted to ${blocked.join(", ")}` };

  // Anything else names a place: "Toronto", "Leipzig", "Nassau". On these boards
  // that means the role is tied to somewhere they cannot work, so it goes. The
  // first run without this rule kept a security guard in the Bahamas.
  return loose
    ? { ok: true, why: `unrecognised restriction "${restriction}", check before applying` }
    : { ok: false, why: `tied to ${restriction}, not worldwide` };
}

/* ------------------------------------------------------------------ level */

const TOO_SENIOR = /\b(senior|sr\.?|lead|principal|staff|director|head of|vp|vice president|chief|architect|manager|expert)\b/i;
const ENTRY_HINT = /\b(junior|jr\.?|graduate|entry.level|intern|internship|trainee|apprentice|associate)\b/i;

/* ------------------------------------------------------------------ field */

/** RemoteOK in particular carries test rows and evergreen "we are hiring" pages. */
const JUNK = /^(test|test job|current openings|job|untitled|example)\b/i;

const RELEVANT = /\b(developer|engineer|software|programmer|full.?stack|back.?end|front.?end|web dev|python|javascript|typescript|react|node|java|qa|test|data|analyst|security|soc|devops|cloud|it support|helpdesk|help desk|technical support)\b/i;

/* ------------------------------------------------------------------ boards */

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

type Raw = Candidate & { _restriction: string };

async function remotive(): Promise<Raw[]> {
  type Job = {
    id: number; url: string; title: string; company_name: string; category: string;
    tags: string[]; job_type: string; publication_date: string;
    candidate_required_location: string; salary: string; description: string;
  };
  const d = await getJson<{ jobs: Job[] }>(
    "https://remotive.com/api/remote-jobs?category=software-dev&limit=200",
  );
  return (d.jobs ?? []).map((j) => ({
    title: j.title,
    company: j.company_name,
    location: j.candidate_required_location || "Remote",
    applyUrl: j.url,
    source: "remotive",
    sourceJobId: String(j.id),
    // Remotive publishes local time with no zone, so it is read as UTC.
    postedAt: j.publication_date ? `${j.publication_date}Z` : null,
    salaryRaw: j.salary || null,
    employmentType: j.job_type ?? null,
    workMode: "REMOTE",
    description: stripHtml(j.description),
    tags: [j.category, ...(j.tags ?? [])].filter(Boolean).slice(0, 8),
    _restriction: j.candidate_required_location ?? "",
  }));
}

async function remoteok(): Promise<Raw[]> {
  type Job = {
    slug: string; id: string; date: string; company: string; position: string;
    tags: string[]; description: string; location: string; url: string;
    apply_url?: string; salary_min?: number; salary_max?: number;
  };
  // The first element is RemoteOK's legal notice, not a job.
  const d = await getJson<unknown[]>("https://remoteok.com/api");
  const jobs = d.slice(1) as Job[];
  return jobs.map((j) => ({
    title: j.position,
    company: j.company,
    location: j.location?.replace(/,\s*$/, "") || "Remote",
    applyUrl: j.apply_url || j.url,
    source: "remoteok",
    sourceJobId: String(j.id),
    postedAt: j.date ?? null,
    salaryMin: j.salary_min || null,
    salaryMax: j.salary_max || null,
    salaryCurrency: "USD",
    salaryPeriod: j.salary_min ? "year" : null,
    workMode: "REMOTE",
    description: stripHtml(j.description),
    tags: (j.tags ?? []).slice(0, 8),
    _restriction: j.location ?? "",
  }));
}

async function arbeitnow(): Promise<Raw[]> {
  type Job = {
    slug: string; company_name: string; title: string; description: string;
    remote: boolean; url: string; tags: string[]; job_types: string[];
    location: string; created_at: number; visa_sponsorship?: boolean;
  };
  const d = await getJson<{ data: Job[] }>("https://www.arbeitnow.com/api/job-board-api");
  return (d.data ?? [])
    // Arbeitnow is overwhelmingly onsite Germany, so only somebody at home
    // there gets the onsite listings.
    .filter((j) => j.remote || home === "DE")
    .map((j) => ({
      title: j.title,
      company: j.company_name,
      location: j.location || "Remote",
      applyUrl: j.url,
      source: "arbeitnow",
      sourceJobId: j.slug,
      postedAt: j.created_at ? new Date(j.created_at * 1000).toISOString() : null,
      workMode: j.remote ? "REMOTE" : "ONSITE",
      employmentType: (j.job_types ?? []).join(" / ") || null,
      description: stripHtml(j.description),
      tags: (j.tags ?? []).slice(0, 8),
      notes: j.visa_sponsorship ? ["employer states visa sponsorship"] : undefined,
      _restriction: j.remote ? (j.location ?? "") : "Germany",
    }));
}

async function himalayas(): Promise<Raw[]> {
  type Job = {
    title: string; excerpt: string; companyName: string; employmentType: string;
    minSalary: number | null; maxSalary: number | null; salaryPeriod: string;
    currency: string; seniority: string[]; locationRestrictions: string[];
    categories: string[]; description: string; pubDate: number; applicationLink: string;
  };
  const d = await getJson<{ jobs: Job[] }>("https://himalayas.app/jobs/api?limit=200");
  return (d.jobs ?? []).map((j) => ({
    title: j.title,
    company: j.companyName,
    location: (j.locationRestrictions ?? []).join(", ") || "Worldwide",
    applyUrl: j.applicationLink,
    source: "himalayas",
    sourceJobId: j.applicationLink,
    postedAt: j.pubDate ? new Date(j.pubDate * 1000).toISOString() : null,
    salaryMin: j.minSalary ?? null,
    salaryMax: j.maxSalary ?? null,
    salaryCurrency: j.currency || null,
    salaryPeriod: j.salaryPeriod === "annual" ? "year" : j.salaryPeriod || null,
    employmentType: j.employmentType ?? null,
    workMode: "REMOTE",
    description: stripHtml(j.description || j.excerpt),
    tags: [...(j.seniority ?? []), ...(j.categories ?? [])].slice(0, 8),
    _restriction: (j.locationRestrictions ?? []).join(", "),
  }));
}

const BOARDS: Record<string, () => Promise<Raw[]>> = {
  remotive, remoteok, arbeitnow, himalayas,
};

/* --------------------------------------------------------------------- main */

type Drop = { reason: string; title: string; source: string };

async function main() {
  console.log(`${C.bold}Free remote boards${C.reset} ${C.dim}(no key, no cost)${C.reset}`);
  console.log(`  boards    ${Object.keys(BOARDS).join(", ")}`);
  console.log(`  open to   ${countryName(home)}`);
  console.log(`  freshness ${days} days`);
  console.log(
    `  filtering ${noFilter ? `${C.yellow}OFF${C.reset}` : "eligibility, level, field"}` +
      `${loose ? ` ${C.yellow}(loose: place-restricted roles kept)${C.reset}` : ""}\n`,
  );

  const raw: Raw[] = [];
  for (const [name, fetcher] of Object.entries(BOARDS)) {
    process.stdout.write(`  ${C.dim}${name.padEnd(10)}${C.reset} `);
    try {
      const jobs = await fetcher();
      raw.push(...jobs);
      console.log(`${C.green}${jobs.length}${C.reset} listings`);
    } catch (err) {
      console.log(`${C.red}failed${C.reset} ${err instanceof Error ? err.message : err}`);
    }
    await sleep(RATE_LIMIT_MS);
  }

  const drops: Drop[] = [];
  const kept: Candidate[] = [];

  for (const j of raw) {
    const { _restriction, ...candidate } = j;
    const drop = (reason: string) => drops.push({ reason, title: j.title, source: j.source });

    const age = daysAgo(j.postedAt);
    if (age !== null && age > days) {
      drop(`older than ${days} days`);
      continue;
    }

    if (!noFilter) {
      // Tags on these boards are close to meaningless - a housekeeping role came
      // through tagged "engineering" - so relevance is judged on the title.
      if (!RELEVANT.test(j.title)) {
        drop("not a tech role");
        continue;
      }
      if (JUNK.test(j.title)) {
        drop("placeholder listing");
        continue;
      }
      if (!keepSenior && TOO_SENIOR.test(j.title) && !ENTRY_HINT.test(j.title)) {
        drop("too senior");
        continue;
      }
      const el = eligible(_restriction);
      if (!el.ok) {
        drop(el.why);
        continue;
      }
      candidate.notes = [
        ...(candidate.notes ?? []),
        el.why,
        "remote board: import it only at or above the minimum fit for remote jobs abroad (Settings > Profile)",
      ];
    }

    kept.push(candidate);
  }

  const unique = dedupe(kept);

  const byReason = drops.reduce<Record<string, number>>((acc, d) => {
    acc[d.reason] = (acc[d.reason] ?? 0) + 1;
    return acc;
  }, {});

  const file = writeSourceFile("boards", null, unique, {
    freshnessDays: days,
    fetched: raw.length,
    dropped: drops.length,
    dropReasons: byReason,
  });

  console.log(`\n${C.bold}Done.${C.reset} ${raw.length} fetched, ${unique.length} kept -> ${file}`);
  const top = Object.entries(byReason).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (top.length) {
    console.log(`${C.dim}Dropped:${C.reset}`);
    for (const [reason, n] of top) console.log(`  ${C.dim}${String(n).padStart(4)}  ${reason}${C.reset}`);
  }
  console.log(
    `${C.dim}These are all remote. Outside the home country they are held to the minimum fit in Settings > Profile.${C.reset}`,
  );
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
