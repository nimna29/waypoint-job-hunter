import type { Prisma, PrismaClient } from "@prisma/client";
import { countryName, isCountryCode } from "./countries";
import { getHome } from "./home";
import { isOtherCategory } from "./track";

/**
 * The countries the user searches outside the home country - Settings >
 * Countries, added 2026-11-29. Chosen from the world list, for IT work, Other
 * work or both, each with its own filter on the board.
 *
 * One AppState row ("countries"): the list in the order the user wants it, and
 * for each country whether to look for IT work, Other work, or both. It drives:
 *  - the Jobs Abroad board: one table per country in this order, and a country
 *    filter with counts (components/job-dashboard.tsx);
 *  - the Add job dialog's country list;
 *  - what an agent is told to search (MCP get_profile), and a Claude Code
 *    session's Jobs Abroad sweep (CLAUDE.md).
 *
 * It never refuses a job. A job in a country that is not on the list still
 * lands on the board, in a table that says so. The importer's own rule for
 * Jobs Abroad is unchanged: every job names the work permit it would be done on.
 *
 * Browser-safe: types and parsing, plus functions that take the database.
 */

export const COUNTRIES_KEY = "countries";
export const MAX_TARGETS = 40;

export type TargetCountry = {
  code: string;
  /** Look for IT work there. */
  it: boolean;
  /** Look for Other work there - warehouse, production, trades. */
  other: boolean;
};

export type CountrySettings = {
  targets: TargetCountry[];
  /** false: nothing saved yet - the list was worked out from the jobs already on Jobs Abroad. */
  saved: boolean;
};

/** Anything malformed is dropped: unknown codes, the home country, repeats. A
 *  country with neither side ticked keeps IT, so it is never silently empty. */
export function parseTargets(v: unknown, home: string): TargetCountry[] {
  const raw = (v as { targets?: unknown } | null)?.targets;
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: TargetCountry[] = [];
  for (const t of list as Partial<Record<keyof TargetCountry, unknown>>[]) {
    const code = typeof t?.code === "string" ? t.code.trim().toUpperCase() : "";
    if (!isCountryCode(code) || code === home || seen.has(code)) continue;
    seen.add(code);
    const other = t.other === true;
    const it = t.it === true || !other;
    out.push({ code, it, other });
    if (out.length >= MAX_TARGETS) break;
  }
  return out;
}

export function sidesLabel(t: Pick<TargetCountry, "it" | "other">): string {
  return t.it && t.other ? "IT and Other jobs" : t.other ? "Other jobs" : "IT jobs";
}

type Db = Pick<PrismaClient, "appState" | "job">;

/**
 * The saved list, or - before anything is saved - the countries the Jobs
 * Abroad tab already holds jobs in, most jobs first. So the board looks the
 * same the day this arrives, and a new install starts with an empty list.
 */
export async function getCountrySettings(db: Db): Promise<CountrySettings> {
  const [row, { country: home }] = await Promise.all([
    db.appState.findUnique({ where: { key: COUNTRIES_KEY } }).catch(() => null),
    getHome(db),
  ]);
  if (row) return { targets: parseTargets(row.value, home), saved: true };
  const groups = await db.job
    .groupBy({ by: ["countryCode", "category"], where: { track: "ABROAD" }, _count: { _all: true } })
    .catch(() => []);
  const byCountry = new Map<string, { n: number; other: boolean }>();
  for (const g of groups) {
    const code = g.countryCode.toUpperCase();
    if (!isCountryCode(code) || code === home) continue;
    const cur = byCountry.get(code) ?? { n: 0, other: false };
    cur.n += g._count._all;
    cur.other ||= isOtherCategory(g.category);
    byCountry.set(code, cur);
  }
  const targets = [...byCountry.entries()]
    .sort((a, b) => b[1].n - a[1].n || countryName(a[0]).localeCompare(countryName(b[0]), "en"))
    .map(([code, v]) => ({ code, it: true, other: v.other }));
  return { targets: parseTargets({ targets }, home), saved: false };
}

export async function setCountrySettings(db: Db, targets: TargetCountry[]): Promise<CountrySettings> {
  const value = { targets: parseTargets({ targets }, (await getHome(db)).country) };
  const json = value as unknown as Prisma.InputJsonObject;
  await db.appState.upsert({
    where: { key: COUNTRIES_KEY },
    create: { key: COUNTRIES_KEY, value: json },
    update: { value: json },
  });
  return { ...value, saved: true };
}

/** The list for an agent (MCP get_profile): where to search, and for what. */
export function countriesForAgent(s: CountrySettings, home: string) {
  return {
    home: { code: home, name: countryName(home) },
    abroad: s.targets.map((t) => ({
      code: t.code,
      name: countryName(t.code),
      sides: [t.it && "IT", t.other && "OTHER"].filter(Boolean),
    })),
    note:
      "Search these countries, in this order, for the sides named. Every job outside the home country goes on Jobs Abroad (track ABROAD) and must name the work permit it would be done on (visaRoute); an Other job abroad uses an Other category. Leave out adverts that say they are for citizens or residents only.",
  };
}
