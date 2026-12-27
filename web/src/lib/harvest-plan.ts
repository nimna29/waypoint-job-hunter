import { adzunaCovers } from "./adzuna-countries";
import { countryName } from "./countries";
import { countryText, isScotland, kmToMiles, usesBuiltInPlan, type Home } from "./home";
import type { TargetCountry } from "./target-countries";

/**
 * The daily harvest's steps, worked out from Settings > Where you search
 * (lib/home.ts) and Settings > Countries. Pure, so the Settings page can show the
 * plan and the harvest script can run it.
 *
 * The scripts know nothing about the settings: each step hands them ordinary
 * flags (--country, --what, --where), the same ones anybody can type.
 *
 * `--label` names the output file. "my-other-..." matters: the harvest archive and
 * cert:demand read the side from "-other-" in the file name.
 */
export type HarvestStep = { side: "IT" | "OTHER"; script: string; args: string[] };

/**
 * The original step list, tuned to one Scottish job search. Still used by a board
 * from before the setting existed, until its owner saves the setting.
 */
export const BUILT_IN_STEPS: HarvestStep[] = [
  // IT 1 - Scotland
  { side: "IT", script: "search:reed", args: ["--preset", "scotland"] },
  { side: "IT", script: "search:adzuna", args: ["--preset", "scotland"] },
  { side: "IT", script: "search:totaljobs", args: [] },
  { side: "IT", script: "search:cwjobs", args: [] },
  { side: "IT", script: "search:myjobscotland", args: [] },
  { side: "IT", script: "search:goodmoves", args: [] },
  { side: "IT", script: "search:jobsac", args: [] },
  { side: "IT", script: "search:gradcracker", args: [] },
  { side: "IT", script: "search:workday", args: [] },
  { side: "IT", script: "search:ats", args: [] },
  // Small companies and startups (2026-10-17) - venture-fund portfolio boards.
  // Welcome to the Jungle is left out: it blocks a fast reader, and a blocked
  // step at 07:00 would only produce an empty file.
  { side: "IT", script: "search:getro", args: [] },
  // IT 2 - the whole UK
  { side: "IT", script: "search:reed", args: ["--preset", "uk"] },
  { side: "IT", script: "search:adzuna", args: ["--preset", "uk"] },
  { side: "IT", script: "search:totaljobs", args: ["--preset", "uk"] },
  { side: "IT", script: "search:cwjobs", args: ["--preset", "uk"] },
  { side: "IT", script: "search:grb", args: [] },
  { side: "IT", script: "search:jobsac", args: ["--preset", "uk"] },
  // The 2026-10-02 expansion - sponsors and part-time
  { side: "IT", script: "search:reed", args: ["--preset", "uk-sponsorship"] },
  { side: "IT", script: "search:adzuna", args: ["--preset", "uk-sponsorship"] },
  { side: "IT", script: "search:reed", args: ["--preset", "it-part-time"] },
  // IT 3 - remote outside the UK
  { side: "IT", script: "search:boards", args: [] },
  // OTHER 1 - Tayside and Fife
  { side: "OTHER", script: "search:reed", args: ["--preset", "other-tayside"] },
  { side: "OTHER", script: "search:adzuna", args: ["--preset", "other-tayside"] },
  { side: "OTHER", script: "search:totaljobs", args: ["--preset", "other-tayside"] },
  { side: "OTHER", script: "search:myjobscotland", args: ["--preset", "other-tayside"] },
  { side: "OTHER", script: "search:goodmoves", args: ["--preset", "other-tayside"] },
];

/** Adzuna is capped at 200 calls a day (one per title and place), so passes abroad stay small. */
const ABROAD_TITLES = 6;
const ABROAD_COUNTRIES = 8;
const EXTRA_TITLES = 6;

const each = (flag: string, values: string[]) => values.flatMap((v) => [flag, v]);

export function planHarvest(h: Home, targets: TargetCountry[] = []): HarvestStep[] {
  if (usesBuiltInPlan(h)) return BUILT_IN_STEPS;
  if (!h.saved) return [];

  const steps: HarvestStep[] = [];
  const cc = h.country.toLowerCase();
  const uk = h.country === "GB";
  const adzuna = adzunaCovers(h.country);
  const senior = h.level === "any" ? ["--keep-senior"] : [];
  // The two APIs keep every level unless told not to; the page readers are the other way round.
  const junior = h.level === "any" ? [] : ["--no-senior"];
  const add = (side: HarvestStep["side"], script: string, args: string[]) => steps.push({ side, script, args });

  /** One pass over the general boards: these titles, in this place ("" = the whole country). */
  const boards = (side: HarvestStep["side"], label: string, titles: string[], place: string, km: number, extra: string[] = []) => {
    if (!titles.length) return;
    const other = side === "OTHER";
    if (uk) {
      add(side, "search:reed", [
        "--label", label, ...each("--keywords", titles), ...(place ? ["--location", place] : []),
        "--distance", String(km ? kmToMiles(km) : 0), ...junior, ...extra,
      ]);
    }
    if (adzuna) {
      add(side, "search:adzuna", [
        "--label", label, "--country", cc, ...each("--what", titles), ...(place ? ["--where", place] : []),
        "--distance", String(km), ...(other ? ["--any-category", "--title-only"] : []), ...junior, ...extra,
      ]);
    }
    // These two read pages rather than an API, and have no part-time filter.
    if (uk && !extra.length) {
      const args = [
        "--label", label, "--side", other ? "other" : "it", ...each("--keyword", titles),
        ...(place ? ["--place", place] : []), ...(km ? ["--radius", String(kmToMiles(km))] : []), ...senior,
      ];
      add(side, "search:totaljobs", args);
      if (!other) add(side, "search:cwjobs", args);
    }
  };

  /* IT: their own area first (or around their town), then the whole country. */
  const near: [string, number] | null = h.area ? [h.area, 0] : h.town ? [h.town, h.distanceKm] : null;
  if (h.itTitles.length) {
    if (near) boards("IT", "my-area", h.itTitles, near[0], near[1]);
    boards("IT", "my-country", h.itTitles, "", 0);
    if (h.partTime) boards("IT", "my-part-time", h.itTitles.slice(0, EXTRA_TITLES), near?.[0] ?? "", near?.[1] ?? 0, ["--part-time"]);
    if (h.sponsorship) {
      const q = h.itTitles.slice(0, EXTRA_TITLES).map((t) => `visa sponsorship ${t}`);
      if (uk) add("IT", "search:reed", ["--label", "my-sponsorship", ...each("--keywords", q), "--distance", "0", ...junior]);
      if (adzuna) add("IT", "search:adzuna", ["--label", "my-sponsorship", "--country", cc, ...each("--what", q), "--distance", "0", ...junior]);
    }

    if (uk) {
      if (isScotland(h)) {
        add("IT", "search:myjobscotland", senior);
        add("IT", "search:goodmoves", senior);
        add("IT", "search:workday", senior);
        add("IT", "search:gradcracker", []);
        add("IT", "search:jobsac", senior);
      } else {
        add("IT", "search:gradcracker", ["--preset", "uk"]);
      }
      add("IT", "search:ats", ["--uk", ...senior]);
      add("IT", "search:grb", senior);
      add("IT", "search:jobsac", ["--preset", "uk", ...senior]);
    }
    add("IT", "search:getro", ["--country", countryName(h.country), ...senior]);
    add("IT", "search:boards", ["--home", h.country, ...senior]);
  }

  /* Other work has to be reachable, so it starts from the town. */
  if (h.otherTitles.length) {
    if (h.town) boards("OTHER", "my-other-near", h.otherTitles, h.town, h.distanceKm);
    else if (h.area) boards("OTHER", "my-other-area", h.otherTitles, h.area, 0);
    else boards("OTHER", "my-other-country", h.otherTitles, "", 0);
    if (isScotland(h)) {
      add("OTHER", "search:myjobscotland", ["--preset", "other-scotland"]);
      add("OTHER", "search:goodmoves", ["--preset", "other-scotland"]);
    }
  }

  /* The countries they would move to, where a free source covers them. */
  for (const t of targets.filter((t) => adzunaCovers(t.code)).slice(0, ABROAD_COUNTRIES)) {
    const code = t.code.toLowerCase();
    if (t.it && h.itTitles.length)
      add("IT", "search:adzuna", ["--label", `my-abroad-${code}`, "--country", code, ...each("--what", h.itTitles.slice(0, ABROAD_TITLES)), "--distance", "0", ...junior]);
    if (t.other && h.otherTitles.length)
      add("OTHER", "search:adzuna", [
        "--label", `my-other-abroad-${code}`, "--country", code, ...each("--what", h.otherTitles.slice(0, ABROAD_TITLES)),
        "--distance", "0", "--any-category", "--title-only", ...junior,
      ]);
  }
  return steps;
}

/** What the app can search by itself in a country, in plain words - for Settings and the first-run screen. */
export function coverageFor(code: string): { automatic: boolean; text: string } {
  const name = countryText(code);
  if (code === "GB")
    return { automatic: true, text: "Reed, Adzuna, Totaljobs, CWJobs, jobs.ac.uk, graduate boards and employers' own careers pages. Reed and Adzuna need a free key." };
  if (adzunaCovers(code))
    return { automatic: true, text: `Adzuna covers ${name} (it needs a free key), plus startup boards and the worldwide remote boards.` };
  return {
    automatic: false,
    text: `No free job board with an open feed covers ${name} yet, so the daily search finds only remote jobs and a few startup roles. Everything else works: paste a job's link to add it, or have a connected agent (Settings > Agents) search the local job sites.`,
  };
}

const SOURCE_NAME: Record<string, string> = {
  "search:reed": "Reed", "search:adzuna": "Adzuna", "search:totaljobs": "Totaljobs", "search:cwjobs": "CWJobs",
  "search:myjobscotland": "myjobscotland", "search:goodmoves": "goodmoves", "search:jobsac": "jobs.ac.uk",
  "search:gradcracker": "Gradcracker", "search:workday": "Employers' careers sites", "search:ats": "Employers' job boards",
  "search:getro": "Startup boards", "search:grb": "GRB graduate board", "search:boards": "Remote job boards",
};

const PASS_NAME: Record<string, string> = {
  "my-area": "your area", "my-country": "the whole country", "my-part-time": "part-time", "my-sponsorship": "visa sponsorship",
  "my-other-near": "Other jobs near you", "my-other-area": "Other jobs in your area", "my-other-country": "Other jobs, whole country",
  scotland: "Scotland", uk: "the whole UK", "uk-sponsorship": "visa sponsorship", "it-part-time": "part-time",
  "other-tayside": "Other jobs, Tayside", "other-scotland": "Other jobs, Scotland",
};

/** One step as a person reads it, from its command ("search:reed --preset uk"): the source, and which pass over it. */
export function nameStep(step: string): { source: string; pass: string | null } {
  const name = step.match(/ --(?:label|preset) (\S+)/)?.[1];
  const abroad = name?.match(/^my-(other-)?abroad-(\w\w)$/);
  const script = step.split(" ")[0];
  return {
    source: SOURCE_NAME[script] ?? script,
    pass: abroad ? `${countryName(abroad[2].toUpperCase())}${abroad[1] ? " (Other jobs)" : ""}` : name ? PASS_NAME[name] ?? name : null,
  };
}

/** The plan as a person reads it: each source once, with its passes. */
export function describePlan(steps: HarvestStep[]): { source: string; passes: string[] }[] {
  const out = new Map<string, string[]>();
  for (const s of steps) {
    const { source, pass } = nameStep([s.script, ...s.args].join(" "));
    out.set(source, [...new Set([...(out.get(source) ?? []), pass ?? "your field"])]);
  }
  return [...out].map(([source, passes]) => ({ source, passes }));
}
