import type { Bucket, EmploymentType, ExperienceLevel, JobCategory, JobTrack, LinkCheck, Prisma, PrismaClient, WorkMode } from "@prisma/client";
import { enrichOne } from "../../scripts/sources/enrich";
import { stripHtml } from "../../scripts/sources/lib";
import { advertId, privateHost } from "./advert-url";
import { SMALL_TAG, STARTUP_TAG } from "./company-size";
import { abroadBucketFor, countryName } from "./countries";
import { todayUtc } from "./dates";
import { currencyFor, getHome, inArea, inferBucket, type Home } from "./home";
import { TRACK_CATEGORIES, TRACK_META } from "./track";
import { dedupeKey } from "./utils";

/**
 * Collected adverts - 2026-12-26. The daily harvest only collects, and until now
 * the one way from there to the board was a Claude Code session reading the files,
 * so somebody who had just installed the app kept an empty board. The screen at
 * /adverts lists what was collected, and Add to board makes a job of one.
 *
 * The adverts are the harvest archive's rows (HarvestAdvert). Used by the screen,
 * its API and the agent tools (lib/mcp/tools.ts), so all three show the same list.
 *
 * One job is often advertised on several boards, and a board gives the same advert
 * a new link each day, so rows are grouped on title, employer and place. Hiding or
 * adding one covers its group, and any copy collected later.
 *
 * Server only.
 */

export const ADVERT_DAYS = [3, 7, 14, 30] as const;
export const PLACES = ["area", "country", "outside"] as const;
/** The user's own area, the rest of their country, or anywhere else - the board's tables (lib/home.ts). */
export type Place = (typeof PLACES)[number];
type Side = Extract<JobTrack, "IT" | "OTHER">;

/** Adzuna and Reed hand over about 500 characters; anything this short is only the opening. */
const SNIPPET = 520;
/** A job on the board this much older than the advert was an earlier opening, not this one. */
const SAME_OPENING_DAYS = 60;
const DAY = 86_400_000;

const LIGHT = {
  key: true, source: true, sourceJobId: true, url: true, title: true, company: true, location: true, postedAt: true,
  closingAt: true, countryCode: true, workMode: true, salaryRaw: true, employmentType: true, sides: true, descLength: true,
  lastFile: true, firstSeenAt: true, hiddenAt: true,
} satisfies Prisma.HarvestAdvertSelect;
type Row = Prisma.HarvestAdvertGetPayload<{ select: typeof LIGHT }>;
type Db = Pick<PrismaClient, "harvestAdvert" | "job" | "appState">;

/* ------------------------------------------------------------------- reading */

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const words = (s: string) => fold(s).replace(/&/g, " and ").replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
const employer = (s: string) => words(s).replace(/( (ltd|limited|plc|llp|inc|llc|gmbh|uk|group))+$/, "");
/** "Dundee (KY15)", "Dundee, Scotland" and "Dundee" are one place. */
const town = (s: string) => words(s.split(/[,;(]/)[0]);
const groupKey = (a: { title: string; company: string | null; location: string | null }) =>
  `${words(a.title)}|${employer(a.company ?? "")}|${town(a.location ?? "")}`;

/** Scraped text without its leftover tags, empty bullets, blank lines and long dashes. */
const tidy = (s: string | null | undefined) =>
  stripHtml((s ?? "").replace(/&plus;/g, "+"))
    .replace(/[^\S\n]+\n/g, "\n")
    .replace(/^[^\S\n]*(?:-[^\S\n]*)+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const pay = (s: string | null | undefined) => tidy(s).replace(/\ba (?=hour\b)/, "an ") || null;

/** Worldwide remote boards: the job is open to several countries, so it has no one country. */
const REMOTE_BOARDS = new Set(["remotive", "remoteok", "arbeitnow", "himalayas"]);
/** Boards that only carry jobs in the UK, for a user who has since moved their home country. */
const UK_BOARDS = new Set(["reed", "totaljobs", "cwjobs", "myjobscotland", "goodmoves", "jobs.ac.uk", "gradcracker", "grb", "cv-library"]);

export function modeOf(a: Pick<Row, "workMode" | "title" | "location" | "source">): WorkMode {
  const s = a.workMode ?? "";
  if (/hybrid/i.test(s)) return "HYBRID";
  if (/remote|telecommute/i.test(s)) return "REMOTE";
  if (/on[-_ ]?site/i.test(s)) return "ONSITE";
  const t = `${a.title} ${a.location ?? ""}`;
  if (/\bhybrid\b/i.test(t)) return "HYBRID";
  return /\bremote\b/i.test(t) || REMOTE_BOARDS.has(a.source) ? "REMOTE" : "UNKNOWN";
}

/** The country an advert is in, or null when it is open to more than one. */
function countryOf(a: Row, home: Home): string | null {
  if (a.countryCode) return a.countryCode;
  // The harvest names a search abroad "adzuna-my-abroad-sg-<date>.json".
  const abroad = /abroad-([a-z]{2})-\d/.exec(a.lastFile)?.[1];
  if (abroad) return abroad.toUpperCase();
  if (a.source === "mycareersfuture") return "SG";
  if (REMOTE_BOARDS.has(a.source) && modeOf(a) !== "ONSITE") return null;
  return UK_BOARDS.has(a.source) ? "GB" : home.country;
}

function placeOf(a: Row, home: Home): Place {
  if (countryOf(a, home) !== home.country) return "outside";
  return inArea(home, { location: a.location ?? "" }) ? "area" : "country";
}

const seen = (a: Row) => (a.postedAt ?? a.firstSeenAt).getTime();

/** The link a person opens: the advert itself, as the source gave it. */
function linkOf(url: string, raw: unknown): string {
  const r = (raw ?? {}) as Record<string, unknown>;
  // LinkedIn's applyUrl is often the employer's form; its jobUrl is the advert.
  const link = [r.jobUrl, r.applyUrl, r.url].find((v): v is string => typeof v === "string" && /^https?:\/\//i.test(v.trim()));
  return link?.trim() ?? url;
}

type BoardJob = { id: string; title: string; company: string; location: string; applyUrl: string | null; discoveredAt: Date };

/** Finds the job already on the board for an advert: the same link, or the same opening. */
async function boardIndex(db: Db) {
  const jobs: BoardJob[] = await db.job.findMany({
    select: { id: true, title: true, company: true, location: true, applyUrl: true, discoveredAt: true },
  });
  const byLink = new Map(jobs.flatMap((j) => (j.applyUrl ? [[advertId(j.applyUrl), j.id] as const] : [])));
  const byOpening = new Map<string, BoardJob>();
  for (const j of jobs) {
    if (!j.company) continue;
    const k = groupKey(j);
    const prev = byOpening.get(k);
    if (!prev || j.discoveredAt > prev.discoveredAt) byOpening.set(k, j);
  }
  return (a: Row): string | null => {
    const link = byLink.get(advertId(a.url));
    if (link) return link;
    const same = byOpening.get(groupKey(a));
    return same && seen(a) - same.discoveredAt.getTime() < SAME_OPENING_DAYS * DAY ? same.id : null;
  };
}

/* --------------------------------------------------------------------- list */

export type AdvertQuery = {
  side?: Side | null;
  days: number;
  /** Every word has to be somewhere in the advert. */
  q?: string;
  place?: Place | null;
  source?: string | null;
  hidden?: boolean;
  /** Only adverts first collected on or after this moment. */
  since?: Date;
  show: number;
};

export type AdvertItem = {
  key: string;
  title: string;
  company: string;
  location: string;
  place: Place;
  /** ISO code, or null when it is open to several countries. */
  country: string | null;
  mode: WorkMode;
  salary: string | null;
  posted: string | null;
  closing: string | null;
  source: string;
  /** Other boards that carry the same opening. */
  alsoOn: string[];
  sides: Side[];
  link: string;
  opening: string;
  length: number;
};

export type AdvertList = {
  items: AdvertItem[];
  total: number;
  places: Record<Place, number>;
  sources: string[];
  /** Left out of the list because they are on the board already. */
  onBoard: number;
  hidden: number;
};

const NAMES: Record<string, string> = {
  adzuna: "Adzuna", reed: "Reed", totaljobs: "Totaljobs", cwjobs: "CWJobs", getro: "Startup boards", grb: "GRB",
  gradcracker: "Gradcracker", linkedin: "LinkedIn", glassdoor: "Glassdoor", indeed: "Indeed", "cv-library": "CV-Library",
  mycareersfuture: "MyCareersFuture", remotive: "Remotive", remoteok: "RemoteOK", arbeitnow: "Arbeitnow", himalayas: "Himalayas",
  workday: "Employer's careers site",
};
export const sourceName = (s: string) => NAMES[s] ?? (s.startsWith("ats:") ? "Employer's careers site" : s);

export async function listAdverts(db: Db, query: AdvertQuery): Promise<AdvertList> {
  const home = await getHome(db);
  const cut = new Date(Date.now() - query.days * DAY);
  const terms = (query.q ?? "").split(/\s+/).filter(Boolean).slice(0, 8);
  const like = (contains: string) => ({ contains, mode: "insensitive" as const });
  const [rows, onBoard] = await Promise.all([
    db.harvestAdvert.findMany({
      where: {
        AND: [
          { OR: [{ postedAt: { gte: cut } }, { postedAt: null, firstSeenAt: { gte: cut } }] },
          { OR: [{ closingAt: null }, { closingAt: { gte: todayUtc() } }] },
          // A web search returns links with no employer - often a page of results, not an advert.
          { company: { not: null }, NOT: { lastFile: { startsWith: "brave-" } } },
          ...(query.side ? [{ sides: { has: query.side } }] : []),
          ...(query.since ? [{ firstSeenAt: { gte: query.since } }] : []),
          ...terms.map((t) => ({ OR: [{ title: like(t) }, { company: like(t) }, { location: like(t) }, { description: like(t) }] })),
        ],
      },
      select: LIGHT,
    }),
    boardIndex(db),
  ]);

  const groups = new Map<string, Row[]>();
  for (const a of rows) {
    const k = groupKey(a);
    const g = groups.get(k);
    if (g) g.push(a);
    else groups.set(k, [a]);
  }

  const places: Record<Place, number> = { area: 0, country: 0, outside: 0 };
  const sources = new Set<string>();
  let onBoardCount = 0;
  let hiddenCount = 0;
  const found: { main: Row; group: Row[]; place: Place }[] = [];
  for (const group of groups.values()) {
    if (group.some(onBoard)) {
      onBoardCount++;
      continue;
    }
    const hidden = group.some((a) => a.hiddenAt);
    if (hidden) hiddenCount++;
    if (hidden !== Boolean(query.hidden)) continue;
    // The fullest copy speaks for the group.
    const main = group.reduce((a, b) => (b.descLength > a.descLength ? b : a));
    for (const a of group) sources.add(sourceName(a.source));
    if (query.source && !group.some((a) => sourceName(a.source) === query.source)) continue;
    const place = placeOf(main, home);
    places[place]++;
    if (!query.place || query.place === place) found.push({ main, group, place });
  }
  found.sort((a, b) => seen(b.main) - seen(a.main) || a.main.key.localeCompare(b.main.key));

  // The text and the raw record are read for the rows on screen only: over a month of adverts they take seconds.
  const page = found.slice(0, query.show);
  const details = new Map(
    (await db.harvestAdvert.findMany({ where: { key: { in: page.map((p) => p.main.key) } }, select: { key: true, raw: true, description: true } })).map(
      (d) => [d.key, d],
    ),
  );
  return {
    items: page.map(({ main: a, group, place }) => {
      const d = details.get(a.key);
      // Collected before 2026-12-26, a page that needs a browser was kept as its menu.
      const menu = a.descLength < SNIPPET && /skip to (main )?content|loading\.\.\./i.test(d?.description ?? "");
      const text = menu ? "" : tidy(d?.description).replace(/^- /, "").replace(/\s+/g, " ");
      return {
        key: a.key,
        title: tidy(a.title),
        company: tidy(a.company),
        location: tidy(a.location),
        place,
        country: countryOf(a, home),
        mode: modeOf(a),
        salary: pay(group.find((g) => g.salaryRaw)?.salaryRaw),
        posted: a.postedAt?.toISOString() ?? null,
        closing: (a.closingAt ?? group.find((g) => g.closingAt)?.closingAt)?.toISOString() ?? null,
        source: sourceName(a.source),
        alsoOn: [...new Set(group.map((g) => sourceName(g.source)))].filter((s) => s !== sourceName(a.source)),
        sides: a.sides.filter((s): s is Side => s === "IT" || s === "OTHER"),
        link: linkOf(a.url, d?.raw),
        opening: text.length > 260 ? `${text.slice(0, 260).replace(/\s\S*$/, "")}...` : text,
        length: a.descLength,
      };
    }),
    total: found.length,
    places,
    sources: [...sources].sort((a, b) => a.localeCompare(b, "en")),
    onBoard: onBoardCount,
    hidden: hiddenCount,
  };
}

/* ---------------------------------------------------------------- one advert */

export type FullAdvert = {
  row: Prisma.HarvestAdvertGetPayload<object>;
  link: string;
  text: string;
  /** false: the board only shares the opening, and the posting's own page could not be read. */
  complete: boolean;
  check: LinkCheck;
  note: string | null;
};

/** One posting's page, or why not. Never waits longer than somebody pressing a button would. */
async function readPosting(link: string) {
  const u = new URL(link);
  if (!/^https?:$/.test(u.protocol) || privateHost(u.hostname)) return { failure: { why: "not a public web page", kind: "FAILED" as const } };
  return Promise.race([
    enrichOne({ title: "", company: null, location: null, applyUrl: link, source: "collected" }),
    new Promise<{ failure: { why: string; kind: "BLOCKED" } }>((r) =>
      setTimeout(() => r({ failure: { why: "the site did not answer in time", kind: "BLOCKED" } }), 12_000).unref(),
    ),
  ]);
}

/**
 * The whole advert. Where the board only handed over the opening, the posting's own
 * page is read now and kept in the archive, so it is fetched once.
 */
export async function fullAdvert(db: Db, key: string): Promise<FullAdvert | null> {
  const row = await db.harvestAdvert.findUnique({ where: { key } });
  if (!row) return null;
  const link = linkOf(row.url, row.raw);
  const have = tidy(row.description);
  if (row.descLength > SNIPPET) return { row, link, text: have, complete: true, check: "NOT_CHECKED", note: null };

  const r = await readPosting(link).catch((e) => ({ failure: { why: e instanceof Error ? e.message : String(e), kind: "FAILED" as const } }));
  const page = "result" in r ? r.result : undefined;
  if (!page) return { row, link, text: have, complete: false, check: r.failure?.kind ?? "FAILED", note: r.failure?.why ?? null };

  const c = page.candidate;
  const text = tidy(c.description);
  // Structured data is the advert. Loose page text only beats having nothing: it carries menus and footers.
  const usable = page.method === "JobPosting" ? text.length >= have.length : !have && text.length >= 400;
  if (!usable) return { row, link, text: have, complete: false, check: "FAILED", note: "the page has no readable advert" };
  const closes = c.notes?.map((n) => /^CLOSING DATE: (\d{4}-\d{2}-\d{2})/.exec(n)?.[1]).find(Boolean);
  const updated = await db.harvestAdvert.update({
    where: { key },
    data: {
      description: text,
      descLength: text.length,
      closingAt: row.closingAt ?? (closes ? new Date(closes) : null),
      salaryRaw: row.salaryRaw ?? c.salaryRaw ?? null,
      employmentType: row.employmentType ?? c.employmentType ?? null,
    },
  });
  return { row: updated, link, text, complete: true, check: "OK", note: `read from the page (${page.method})` };
}

/* ---------------------------------------------------------- onto the board */

const CATEGORY: [RegExp, JobCategory][] = [
  [/\b(cyber|security|soc|penetration|infosec)\b/i, "SECURITY"],
  [/\b(devops|cloud|sre|site reliability|platform engineer|infrastructure)\b/i, "DEVOPS_CLOUD"],
  [/\b(support|service desk|help ?desk|technician|1st line|2nd line|first line|second line|desktop)\b/i, "IT_SUPPORT"],
  [/\b(data|analytics|analyst|machine learning|ai|ml|bi)\b/i, "DATA_AI"],
];
const OTHER_CATEGORY: [RegExp, JobCategory][] = [
  [/\b(hydraulic|hose|workshop|fitter|mechanic)\b/i, "HYDRAULICS_WORKSHOP"],
  [/\b(cnc|machinist|lathe|miller|turner)\b/i, "MACHINING"],
  [/\b(production|assembl\w*|manufacturing|machine operator|factory|process operat\w*)\b/i, "PRODUCTION"],
  [/\b(warehouse|picker|packer|stores?|goods in|parcel|sort\w*|logistics|forklift|delivery station)\b/i, "WAREHOUSE"],
];
const pick = <T>(rules: [RegExp, T][], s: string, otherwise: T): T => rules.find(([re]) => re.test(s))?.[1] ?? otherwise;

const EMPLOYMENT: [RegExp, EmploymentType][] = [
  [/apprentic/i, "APPRENTICESHIP"], [/intern(ship)?\b/i, "INTERNSHIP"], [/placement/i, "PLACEMENT"], [/graduate[ _]?scheme/i, "GRADUATE_SCHEME"],
  [/part[-_ ]?time/i, "PART_TIME"], [/contract|fixed/i, "CONTRACT"], [/temp/i, "TEMPORARY"], [/full[-_ ]?time|permanent/i, "FULL_TIME"],
];
const LEVEL: [RegExp, ExperienceLevel][] = [
  [/\bintern(ship)?\b/i, "INTERN"], [/\bgraduate\b/i, "GRADUATE"], [/\b(junior|jr)\b/i, "JUNIOR"],
  [/\b(trainee|entry[- ]level|apprentice)\b/i, "ENTRY"], [/\b(senior|sr|lead|principal|head of)\b/i, "SENIOR"],
];

const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 1000 ? Math.round(v) : null);

export type Added =
  | { ok: true; id: string; created: boolean; track: JobTrack; complete: boolean; note: string | null }
  | { ok: false; status: number; error: string };

/**
 * Make a job of a collected advert: New, unscored, in the table its location belongs
 * to, with the full advert text. It is the user's own pick, like Add job manually, so
 * Settings > Profile's limits are not applied. `agent` is stricter: a job abroad needs
 * the permit it would be done on, as an import does.
 */
export async function addAdvert(
  db: PrismaClient,
  key: string,
  opts: { side?: Side; visaRoute?: string; agent?: string | true } = {},
): Promise<Added> {
  const light = await db.harvestAdvert.findUnique({ where: { key }, select: LIGHT });
  if (!light) return { ok: false, status: 404, error: "That advert is not in the collection any more." };
  const [home, onBoard] = await Promise.all([getHome(db), boardIndex(db)]);
  const already = onBoard(light);
  const existing = async (id: string): Promise<Added> => {
    const j = await db.job.findUniqueOrThrow({ where: { id }, select: { track: true } });
    return { ok: true, id, created: false, track: j.track, complete: true, note: "It was already on your board." };
  };
  if (already) return existing(already);

  const side: Side = opts.side && light.sides.includes(opts.side) ? opts.side : light.sides.includes("IT") ? "IT" : "OTHER";
  const country = countryOf(light, home);
  const mode = modeOf(light);
  const location = tidy(light.location);
  /* Outside the home country only remote IT work belongs on the main board; anything
     else is a move, and goes on Jobs Abroad. */
  const track: JobTrack = country === home.country || (side === "IT" && (mode === "REMOTE" || !country)) ? side : "ABROAD";
  if (track === "ABROAD" && opts.agent && !opts.visaRoute?.trim()) {
    return { ok: false, status: 400, error: `"${light.title}" is in ${countryName(country)}, so it goes on Jobs Abroad: name the work permit in visaRoute.` };
  }

  const full = await fullAdvert(db, key);
  if (!full) return { ok: false, status: 404, error: "That advert is not in the collection any more." };
  const { row, link, text, complete } = full;
  const raw = row.raw as Record<string, unknown>;
  const title = tidy(row.title);
  const code = country ?? "ZZ";
  const bucket: Bucket = track === "ABROAD" ? abroadBucketFor(code) : inferBucket({ countryCode: code, location }, home);
  const category = pick(side === "OTHER" ? OTHER_CATEGORY : CATEGORY, title, TRACK_META[side].defaultCategory);
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((t) => t === SMALL_TAG || t === STARTUP_TAG) : [];
  const dedupe = dedupeKey(row.source, link);
  const who = opts.agent ? ` by ${opts.agent === true ? "an agent" : opts.agent}` : "";

  try {
    const job = await db.job.create({
      data: {
        title,
        company: tidy(row.company),
        location,
        country: country ? countryName(country) : "To confirm",
        countryCode: code,
        region: bucket === "SCOTLAND" ? home.area : null,
        workMode: mode,
        bucket,
        track,
        category: TRACK_CATEGORIES[track].includes(category) ? category : TRACK_META[track].defaultCategory,
        visaRoute: track === "ABROAD" ? opts.visaRoute?.trim() || null : null,
        employmentType: pick(EMPLOYMENT, row.employmentType ?? title, "UNKNOWN"),
        experienceLevel: pick(LEVEL, title, "UNKNOWN"),
        tags: tags as string[],
        salaryMin: amount(raw.salaryMin),
        salaryMax: amount(raw.salaryMax),
        salaryCurrency: (typeof raw.salaryCurrency === "string" && raw.salaryCurrency) || currencyFor(code) || currencyFor(home.country) || "USD",
        salaryPeriod: typeof raw.salaryPeriod === "string" ? raw.salaryPeriod : null,
        salaryRaw: pay(row.salaryRaw),
        applyUrl: link,
        source: row.source,
        sourceJobId: row.sourceJobId,
        dedupeKey: dedupe,
        postedAt: row.postedAt,
        closingAt: row.closingAt,
        description: text || null,
        linkCheck: full.check,
        linkCheckNote: full.note,
        linkCheckedAt: full.check === "NOT_CHECKED" ? null : new Date(),
        activities: {
          create: { type: "CREATED", message: `Added from Collected adverts${who} - found on ${sourceName(row.source)}${complete ? "" : " (opening lines only)"}` },
        },
      },
      select: { id: true },
    });
    return {
      ok: true, id: job.id, created: true, track, complete,
      note: complete ? null : "Only the opening of the advert could be read. Open the posting and paste the rest into the job's description before you score it.",
    };
  } catch (e) {
    // Pressed twice, or added by an agent at the same moment.
    const other = await db.job.findUnique({ where: { dedupeKey: dedupe }, select: { id: true } });
    if (other) return existing(other.id);
    throw e;
  }
}

/** Hide an advert, or bring it back, with the other copies of the same opening. */
export async function setHidden(db: Db, key: string, hidden: boolean): Promise<boolean> {
  const a = await db.harvestAdvert.findUnique({ where: { key }, select: { title: true, company: true, location: true } });
  if (!a) return false;
  // Rows sharing the title's longest word, narrowed in code: the comparison ignores accents, punctuation and "Ltd".
  const word = (a.title.match(/[\p{L}\p{N}]+/gu) ?? [a.title]).reduce((x, y) => (y.length > x.length ? y : x));
  const near = await db.harvestAdvert.findMany({
    where: { title: { contains: word, mode: "insensitive" } },
    select: { key: true, title: true, company: true, location: true },
  });
  const keys = near.filter((n) => groupKey(n) === groupKey(a)).map((n) => n.key);
  await db.harvestAdvert.updateMany({ where: { key: { in: [key, ...keys] } }, data: { hiddenAt: hidden ? new Date() : null } });
  return true;
}
