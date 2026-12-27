/**
 * Find alumni of your own universities who work at the employers you want to
 * get into - `npm run alumni:find`.
 *
 * WHY THIS EXISTS. An alumni referral ask is answered far more often than a
 * cold message or an application (40-55% against single figures, in the
 * outreach notes this was built from). The blocker is rarely the message; it
 * is not knowing who to send it to.
 *
 *   cd web
 *   npm run alumni:find                      # every target, every school
 *   npm run alumni:find -- --dry-run         # show the queries, spend nothing
 *   npm run alumni:find -- --company "Acme" --company "Globex"
 *   npm run alumni:find -- --school <key>    # one school only
 *
 * WHAT IT SEARCHES is yours, in profile/alumni-search.json in the data folder
 * (personal, so never in git): your schools, the employers worth a referral
 * ask, and a few broad searches per school. Run it once without the file and
 * it prints one to start from.
 *
 * HOW IT SEARCHES, AND WHY NOT LINKEDIN DIRECTLY. LinkedIn blocks automated
 * access and restricts accounts that use it. This never touches LinkedIn: it
 * asks Brave for the *public* profile pages LinkedIn itself publishes to search
 * engines - what a person sees in a Google result. Nothing here logs in,
 * connects or sends; every message goes from your own account, by hand.
 *
 * It is a starting list, not the finished article. LinkedIn's own Alumni tool
 * is more accurate and free - this tells you which companies are worth opening
 * it for.
 */
import fs from "fs";
import path from "path";
import {
  C, Caps, all, has, keyPrint, printBudget, readUsage, recordRequest, remaining, sleep, val, SOURCES_DIR,
} from "./lib";
import { DATA_ROOT } from "../../src/lib/paths";

const API = "https://api.search.brave.com/res/v1/web/search";
const RATE_LIMIT_MS = 1100;

/** Same ledger and the same caps as the job search - one Brave budget. */
const CAPS: Caps = {
  perMonth: Number(process.env.BRAVE_MONTHLY_CAP ?? 900),
  perRun: Number(process.env.BRAVE_RUN_CAP ?? 60),
};

type School = string;
type Settings = {
  /** A short key, and the university's name in quotes as LinkedIn writes it. */
  schools: Record<School, string>;
  /**
   * Employers worth a referral ask, in priority order. Leave recruitment
   * agencies out: a referral works because the person already works where the
   * job is.
   */
  targets: { company: string; why: string }[];
  /** Broad sweeps that surface alumni the company list would miss. */
  discovery: { school: School; q: string; why: string }[];
};

const SETTINGS_FILE = path.join(DATA_ROOT, "profile", "alumni-search.json");
const EXAMPLE: Settings = {
  schools: { uni: '"University of Example"' },
  targets: [{ company: "Acme Ltd", why: "hiring graduates near you" }],
  discovery: [{ school: "uni", q: "graduate software engineer United Kingdom", why: "your own path" }],
};

function readSettings(): Settings {
  let s: Partial<Settings>;
  try {
    s = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
  } catch {
    console.error(`${C.red}No ${SETTINGS_FILE}${C.reset}`);
    console.error("Create it - your universities, the employers to search, and a few broad searches:\n");
    console.error(JSON.stringify(EXAMPLE, null, 2));
    process.exit(1);
  }
  if (!s.schools || !Object.keys(s.schools).length) {
    console.error(`${C.red}${SETTINGS_FILE} names no schools.${C.reset}`);
    process.exit(1);
  }
  return { schools: s.schools, targets: s.targets ?? [], discovery: s.discovery ?? [] };
}

const { schools: SCHOOLS, targets: TARGETS, discovery: DISCOVERY } = readSettings();

type Hit = {
  name: string;
  headline: string;
  url: string;
  school: School;
  matchedOn: string;
  why: string;
};

const KEY = process.env.BRAVE_API_KEY;
/** Its searches are counted for the key they were made with. */
const COUNT = keyPrint(KEY?.trim());

async function search(q: string): Promise<{ title: string; url: string; description: string }[]> {
  const res = await fetch(`${API}?q=${encodeURIComponent(q)}&count=20&country=GB`, {
    headers: { Accept: "application/json", "X-Subscription-Token": KEY! },
  });
  recordRequest("brave", COUNT);
  if (!res.ok) {
    console.log(`  ${C.red}${res.status}${C.reset} ${q.slice(0, 60)}`);
    return [];
  }
  const json = (await res.json()) as { web?: { results?: { title: string; url: string; description: string }[] } };
  return json.web?.results ?? [];
}

/**
 * LinkedIn publishes a public profile title as "Name - Headline - Company | LinkedIn".
 * Anything that does not split that way is a company page or a post, not a person.
 */
function parse(title: string): { name: string; headline: string } | null {
  const clean = title.replace(/\s*\|\s*LinkedIn\s*$/i, "").trim();
  const parts = clean.split(/\s+-\s+/);
  if (parts.length < 2) return null;
  const name = parts[0].trim();
  // A person's name: two or three words, no company suffixes.
  if (!/^[\p{L}'.-]+(?:\s+[\p{L}'.-]+){1,3}$/u.test(name)) return null;
  if (/\b(ltd|limited|inc|plc|llp|group|solutions|university|college)\b/i.test(name)) return null;
  return { name, headline: parts.slice(1).join(" - ").trim() };
}

async function main() {
  const dryRun = has("dry-run");
  if (!KEY && !dryRun) {
    console.error(`${C.red}BRAVE_API_KEY is not set${C.reset}`);
    process.exit(1);
  }

  const onlySchool = val("school");
  if (onlySchool && !(onlySchool in SCHOOLS)) {
    console.error(`${C.red}No school "${onlySchool}" in ${SETTINGS_FILE}${C.reset} - use one of: ${Object.keys(SCHOOLS).join(", ")}`);
    process.exit(1);
  }
  const onlyCompanies = all("company");
  const schools: School[] = onlySchool ? [onlySchool] : Object.keys(SCHOOLS);

  const targets = onlyCompanies.length
    ? onlyCompanies.map((c) => ({ company: c, why: "requested" }))
    : TARGETS;

  // Build the query matrix. Company queries for both schools, then the sweeps.
  const queries: { q: string; school: School; matchedOn: string; why: string }[] = [];
  for (const t of targets) {
    for (const s of schools) {
      queries.push({
        q: `site:linkedin.com/in ${SCHOOLS[s]} "${t.company}"`,
        school: s,
        matchedOn: t.company,
        why: t.why,
      });
    }
  }
  if (!onlyCompanies.length) {
    for (const d of DISCOVERY) {
      if (!schools.includes(d.school) || !SCHOOLS[d.school]) continue;
      queries.push({
        q: `site:linkedin.com/in ${SCHOOLS[d.school]} ${d.q}`,
        school: d.school,
        matchedOn: `(sweep) ${d.q}`,
        why: d.why,
      });
    }
  }

  printBudget("brave", CAPS, undefined, COUNT);
  const left = remaining("brave", CAPS, COUNT);
  const budget = Math.min(left, CAPS.perRun);
  const batch = queries.slice(0, budget);

  console.log(`\n  ${queries.length} queries, running ${batch.length} within budget\n`);

  if (dryRun) {
    batch.forEach((b) => console.log(`  ${C.dim}${b.q}${C.reset}`));
    console.log(`\n${C.cyan}DRY RUN - nothing was spent${C.reset}`);
    return;
  }

  const hits = new Map<string, Hit>();
  for (const [i, b] of batch.entries()) {
    const results = await search(b.q);
    let found = 0;
    for (const r of results) {
      if (!/linkedin\.com\/in\//i.test(r.url)) continue;
      const p = parse(r.title);
      if (!p) continue;
      const url = r.url.split("?")[0].replace(/\/$/, "");
      const existing = hits.get(url);
      if (existing) {
        if (!existing.matchedOn.includes(b.matchedOn)) existing.matchedOn += `, ${b.matchedOn}`;
        continue;
      }
      hits.set(url, {
        name: p.name,
        headline: p.headline || r.description.slice(0, 110),
        url,
        school: b.school,
        matchedOn: b.matchedOn,
        why: b.why,
      });
      found++;
    }
    console.log(`  ${String(i + 1).padStart(2)}/${batch.length} ${found ? C.green : C.dim}${String(found).padStart(2)}${C.reset} ${b.matchedOn}`);
    await sleep(RATE_LIMIT_MS);
  }

  const rows = [...hits.values()].sort(
    (a, b) => a.school.localeCompare(b.school) || a.matchedOn.localeCompare(b.matchedOn),
  );

  const stamp = new Date().toISOString().slice(0, 10);
  const out = path.join(SOURCES_DIR, `alumni-${stamp}.json`);
  fs.writeFileSync(out, JSON.stringify(rows, null, 2));

  console.log(`\n${C.bold}${rows.length} public profiles${C.reset} -> ${out}\n`);
  for (const r of rows) {
    console.log(`  ${C.cyan}${r.name}${C.reset} ${C.dim}(${r.school})${C.reset}`);
    console.log(`    ${r.headline.slice(0, 100)}`);
    console.log(`    ${C.dim}${r.matchedOn} | ${r.url}${C.reset}`);
  }

  const u = readUsage("brave", COUNT);
  console.log(`\n  ${C.dim}brave: ${u.monthRequests} / ${CAPS.perMonth} this month${C.reset}`);
  console.log(
    `\n  ${C.yellow}Nothing here has been contacted.${C.reset} Open each profile, confirm the school on`,
  );
  console.log(`  the page itself, then connect WITH NO NOTE and message once they accept.`);
}

main();
