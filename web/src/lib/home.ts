import type { Bucket, JobTrack, Prisma, PrismaClient } from "@prisma/client";
import { abroadBucketFor, countryName, isCountryCode } from "./countries";
import { BUCKET_META } from "./constants";
import { trackForCategory } from "./track";

/**
 * Where the user searches: the home country, their own area of it, the town
 * they travel from, and the job titles to look for - Settings > Where you search
 * (2026-12-25). Until then the home country was the UK and the searches were
 * fixed in the scripts, so the app only worked for one kind of job search.
 *
 * One AppState row ("search"). It drives the main board's tables, the importer's
 * rules, the Add job dialog, what an agent is told, and the daily harvest
 * (lib/harvest-plan.ts). Countries outside home are lib/target-countries.ts.
 *
 * The stored `bucket` keeps its old names, so no existing row had to change:
 *   SCOTLAND              the user's own area
 *   UK                    the rest of the home country (all of it with no area)
 *   INTERNATIONAL_REMOTE  outside the home country, remote only
 * Never show those names - use homeBucketMeta().
 *
 * Browser-safe: types and parsing, plus functions that take the database.
 */

export const SEARCH_KEY = "search";
export const DEFAULT_COUNTRY = "GB";
export const MAX_TITLES = 15;
export const MAX_PLACES = 40;

export type HomeSettings = {
  /** ISO code of the home country. */
  country: string;
  /** Their own region, state or city region - its jobs get the first table. "" for none. */
  area: string;
  /** Other names an advert uses for the area: its towns, or a short form such as TX. */
  areaPlaces: string[];
  /** The town they travel from, for work that has to be reachable. */
  town: string;
  distanceKm: number;
  itTitles: string[];
  otherTitles: string[];
  /** entry: leave senior titles out. any: keep them. */
  level: "entry" | "any";
  /** Extra passes: part-time roles, and adverts that mention visa sponsorship. */
  partTime: boolean;
  sponsorship: boolean;
};

export type Home = HomeSettings & {
  /** false: nothing chosen yet - see getHome. */
  saved: boolean;
};

export const EMPTY_HOME: HomeSettings = {
  country: DEFAULT_COUNTRY,
  area: "",
  areaPlaces: [],
  town: "",
  distanceKm: 40,
  itTitles: [],
  otherTitles: [],
  level: "entry",
  partTime: false,
  sponsorship: false,
};

export const SUGGESTED_IT = [
  "graduate software engineer", "junior developer", "junior software engineer", "software developer",
  "junior data analyst", "junior QA tester", "IT support", "IT technician", "service desk analyst", "cyber security analyst",
];
export const SUGGESTED_OTHER = [
  "warehouse operative", "warehouse assistant", "picker packer", "production operative", "machine operator",
  "retail assistant", "kitchen assistant", "cleaner",
];

/* ------------------------------------------------------------------- parsing */

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function list(v: unknown, max: number, length: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of Array.isArray(v) ? v : []) {
    const s = text(item, length);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/** Anything malformed falls back to the empty value for that field. */
export function parseHome(v: unknown): HomeSettings {
  const o = (v ?? {}) as Partial<Record<keyof HomeSettings, unknown>>;
  const country = text(o.country, 2).toUpperCase();
  const km = typeof o.distanceKm === "number" && Number.isFinite(o.distanceKm) ? Math.round(o.distanceKm) : EMPTY_HOME.distanceKm;
  return {
    country: isCountryCode(country) ? country : DEFAULT_COUNTRY,
    area: text(o.area, 60),
    areaPlaces: list(o.areaPlaces, MAX_PLACES, 60),
    town: text(o.town, 60),
    distanceKm: Math.min(200, Math.max(1, km)),
    itTitles: list(o.itTitles, MAX_TITLES, 60),
    otherTitles: list(o.otherTitles, MAX_TITLES, 60),
    level: o.level === "any" ? "any" : "entry",
    partTime: o.partTime === true,
    sponsorship: o.sponsorship === true,
  };
}

/* --------------------------------------------------------------------- words */

/** Countries English puts "the" in front of, and short names people use in a sentence. */
const SHORT: Record<string, string> = { GB: "UK", US: "US", AE: "UAE" };
const WITH_THE = new Set("GB US AE NL PH BS GM MV DO KM MH SB CF CD".split(" "));

/** "UK", "US", "Philippines" - for a table heading. */
export const countryShort = (code: string) => SHORT[code] ?? countryName(code);
/** "the UK", "the Philippines", "Canada" - inside a sentence. */
export const countryText = (code: string) => `${WITH_THE.has(code) ? "the " : ""}${countryShort(code)}`;

const AMERICAN = new Set(["US", "PH", "PR"]);
/** The English the app's AI writes for this user. */
export const englishFor = (code: string) => (AMERICAN.has(code) ? "American English" : "British English");

const CURRENCY: Record<string, string> = {
  GB: "GBP", US: "USD", AU: "AUD", NZ: "NZD", CA: "CAD", IN: "INR", SG: "SGD", ZA: "ZAR", CH: "CHF", BR: "BRL", MX: "MXN",
  PL: "PLN", SE: "SEK", NO: "NOK", DK: "DKK", CZ: "CZK", HU: "HUF", RO: "RON", JP: "JPY", CN: "CNY", HK: "HKD", TW: "TWD",
  KR: "KRW", PH: "PHP", TH: "THB", MY: "MYR", ID: "IDR", VN: "VND", LK: "LKR", PK: "PKR", BD: "BDT", NP: "NPR", AE: "AED",
  SA: "SAR", QA: "QAR", KW: "KWD", BH: "BHD", OM: "OMR", IL: "ILS", TR: "TRY", EG: "EGP", NG: "NGN", KE: "KES", GH: "GHS",
  UA: "UAH", AR: "ARS", CL: "CLP", CO: "COP", PE: "PEN",
  ...Object.fromEntries("AT BE HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES".split(" ").map((c) => [c, "EUR"])),
};
/** The currency a country pays in, or null where the app does not know it. */
export const currencyFor = (code: string): string | null => CURRENCY[code] ?? null;

/** Miles where people give distances in miles, kilometres everywhere else. */
export const usesMiles = (code: string) => code === "GB" || code === "US";
export const kmToMiles = (km: number) => Math.max(1, Math.round(km / 1.609));
export const milesToKm = (miles: number) => Math.max(1, Math.round(miles * 1.609));

/* ------------------------------------------------------------- which table */

/** Areas whose towns the app already knows, so the user need not list them. */
const KNOWN_PLACES: Record<string, string[]> = {
  "GB:scotland": [
    "scotland", "edinburgh", "glasgow", "dundee", "aberdeen", "perth", "stirling",
    "inverness", "fife", "livingston", "falkirk", "paisley", "kirkcaldy", "ayr",
    "st andrews", "glenrothes", "motherwell", "hamilton", "east kilbride",
    "cumbernauld", "dunfermline", "greenock", "irvine", "kilmarnock", "elgin",
    "leith", "musselburgh", "linlithgow", "galashiels", "lanarkshire",
    "renfrewshire", "midlothian", "east lothian", "west lothian", "tayside",
    "highlands", "borders", "argyll", "moray", "angus", "clackmannanshire",
  ],
};

export const isScotland = (h: Pick<HomeSettings, "country" | "area">) =>
  h.country === "GB" && h.area.trim().toLowerCase() === "scotland";

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether an advert's location is in the user's own area. */
export function inArea(h: HomeSettings, job: { location: string; region?: string | null }): boolean {
  if (!h.area) return false;
  if (job.region && fold(job.region).toLowerCase() === fold(h.area).toLowerCase()) return true;
  const where = fold(job.location);
  const known = KNOWN_PLACES[`${h.country}:${h.area.toLowerCase()}`];
  if (known?.some((p) => where.toLowerCase().includes(p))) return true;
  return [h.area, ...h.areaPlaces].some((p) => {
    const f = fold(p);
    // A short form such as TX or OR is matched in capitals, or "or" would put every advert in Oregon.
    const code = f.length <= 3 && f === f.toUpperCase();
    return new RegExp(`(?<![\\p{L}\\p{N}])${esc(f)}(?![\\p{L}\\p{N}])`, code ? "u" : "iu").test(where);
  });
}

export function inferBucket(
  job: { countryCode: string; location: string; region?: string | null },
  h: HomeSettings,
): "SCOTLAND" | "UK" | "INTERNATIONAL_REMOTE" {
  if (job.countryCode !== h.country) return "INTERNATIONAL_REMOTE";
  return inArea(h, job) ? "SCOTLAND" : "UK";
}

/** The main board's tables for one side, in order. The Other side has no table abroad. */
export function homeBuckets(track: JobTrack, h: HomeSettings): Bucket[] {
  const home: Bucket[] = h.area ? ["SCOTLAND", "UK"] : ["UK"];
  return track === "OTHER" ? home : [...home, "INTERNATIONAL_REMOTE"];
}

type BucketText = { label: string; short: string; blurb: string; accent: string };

/** What each table is called for this user. `limits` words the blurbs that depend on them. */
export function homeBucketMeta(
  h: HomeSettings,
  limits: { noDrivingLicence?: boolean; internationalMinFit?: number | null } = {},
): Record<Bucket, BucketText> {
  const country = countryText(h.country);
  const min = limits.internationalMinFit;
  const abroad = (b: Bucket): BucketText => ({ ...BUCKET_META[b], short: BUCKET_META[b].label });
  return {
    SCOTLAND: {
      ...BUCKET_META.SCOTLAND,
      label: h.area || "Your area",
      short: h.area || "Your area",
      blurb: "Top priority - onsite, hybrid or remote",
    },
    UK: {
      ...BUCKET_META.UK,
      label: h.area ? `Rest of ${SHORT[h.country] ?? country}` : countryName(h.country),
      short: h.area ? `Rest of ${SHORT[h.country] ?? country}` : countryShort(h.country),
      blurb: `Onsite, hybrid or remote anywhere in ${country}`,
    },
    INTERNATIONAL_REMOTE: {
      ...BUCKET_META.INTERNATIONAL_REMOTE,
      label: "International - Remote only",
      short: "International remote",
      blurb: `Outside ${country}, remote only${min != null ? `, fit score ${min.toFixed(1)} or above` : ""}`,
    },
    ABROAD_IRELAND: abroad("ABROAD_IRELAND"),
    ABROAD_EUROPE: abroad("ABROAD_EUROPE"),
    ABROAD_WORLD: abroad("ABROAD_WORLD"),
  };
}

/** The Other side's blurbs: getting there is what decides that work. */
export function otherBucketBlurb(b: Bucket, limits: { noDrivingLicence?: boolean }): string | null {
  if (b === "SCOTLAND")
    return limits.noDrivingLicence
      ? "Top priority - reachable without a car at the shift's start time"
      : "Top priority - within reach of home at the shift's start time";
  return b === "UK" ? "Only where the pay would cover moving for it" : null;
}

/* ------------------------------------------------------------------ database */

type Db = Pick<PrismaClient, "appState" | "job">;

/**
 * The saved settings. Before anything is saved: a database that already holds
 * jobs from the time the UK and Scotland were built in keeps exactly that board
 * (and its searches - see `usesBuiltInPlan`); an empty one gets the UK with no area,
 * which only matters until the first-run screen has asked.
 */
export async function getHome(db: Db): Promise<Home> {
  const row = await db.appState.findUnique({ where: { key: SEARCH_KEY } }).catch(() => null);
  if (row) return { ...parseHome(row.value), saved: true };
  const scottish = await db.job.findFirst({ where: { bucket: "SCOTLAND" }, select: { id: true } }).catch(() => null);
  if (!scottish) return { ...EMPTY_HOME, saved: false };
  return { ...EMPTY_HOME, area: "Scotland", town: "Dundee", distanceKm: 32, itTitles: SUGGESTED_IT, otherTitles: SUGGESTED_OTHER, saved: false };
}

/** A board from before the setting existed: the daily harvest keeps its original step list. */
export const usesBuiltInPlan = (h: Home) => !h.saved && isScotland(h);
/** Whether the app knows enough to search by itself. */
export const readyToSearch = (h: Home) => h.saved || usesBuiltInPlan(h);

const sameArea = (a: HomeSettings, b: HomeSettings) =>
  a.country === b.country &&
  a.area.toLowerCase() === b.area.toLowerCase() &&
  a.areaPlaces.join("|").toLowerCase() === b.areaPlaces.join("|").toLowerCase();

/**
 * Save the settings. When the country or the area changed, every job on the
 * main board is put in the table it now belongs to, and a Jobs Abroad job in
 * the new home country comes onto the main board. Nothing is ever deleted.
 * An unchanged area moves nothing, so a job filed by hand stays where it is.
 */
export async function setHome(db: PrismaClient, input: unknown): Promise<{ home: Home; moved: number }> {
  const before = await getHome(db);
  const next = parseHome(input);
  const json = next as unknown as Prisma.InputJsonObject;
  const moved = await db.$transaction(
    async (tx) => {
      await tx.appState.upsert({ where: { key: SEARCH_KEY }, create: { key: SEARCH_KEY, value: json }, update: { value: json } });
      if (sameArea(before, next)) return 0;
      const jobs = await tx.job.findMany({
        select: { id: true, track: true, category: true, countryCode: true, location: true, region: true, bucket: true },
      });
      const groups = new Map<string, { track: JobTrack; bucket: Bucket; ids: string[] }>();
      for (const j of jobs) {
        const track = j.track === "ABROAD" && j.countryCode === next.country ? trackForCategory(j.category) : j.track;
        const bucket = track === "ABROAD" ? abroadBucketFor(j.countryCode) : inferBucket(j, next);
        if (track === j.track && bucket === j.bucket) continue;
        const key = `${track}|${bucket}`;
        const g = groups.get(key) ?? { track, bucket, ids: [] };
        g.ids.push(j.id);
        groups.set(key, g);
      }
      let n = 0;
      for (const g of groups.values()) {
        n += (await tx.job.updateMany({ where: { id: { in: g.ids } }, data: { track: g.track, bucket: g.bucket } })).count;
      }
      return n;
    },
    { timeout: 60_000 },
  );
  return { home: { ...next, saved: true }, moved };
}

/** The settings for an agent (MCP get_profile): where to search, and for what. */
export function homeForAgent(h: Home) {
  return {
    chosen: h.saved,
    country: { code: h.country, name: countryName(h.country) },
    area: h.area || null,
    town: h.town || null,
    withinKmOfTown: h.town ? h.distanceKm : null,
    titles: { IT: h.itTitles, OTHER: h.otherTitles },
    level: h.level === "entry" ? "entry level - leave senior roles out" : "any level",
    alsoPartTime: h.partTime,
    alsoSponsorship: h.sponsorship,
    currency: currencyFor(h.country),
    note: `Search the area first, then the rest of ${countryText(h.country)}. Jobs in ${countryText(h.country)} go on track IT or OTHER. Leave out bucket when importing - the app works out the table from the location.`,
  };
}
