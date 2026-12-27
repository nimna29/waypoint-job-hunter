/**
 * The daily harvest - every FREE source, one after another, with nobody watching.
 * Added 2026-10-08: "I don't want to keep doing the job search
 * manually".
 *
 * It only COLLECTS. Each step is an ordinary search script, so it writes the same
 * `data/sources/<source>-<preset>-<stamp>.json` file it always does. When the steps
 * are done the files are read into the database, where the Collected adverts screen
 * (/adverts, 2026-12-26) lists them. Nothing reaches the board until the user adds
 * it there, or a Claude session or agent triages, scores and imports it - the
 * honesty rules on scoring do not change because the collecting is automatic.
 * So when they next say "start job search", the slow half is already done.
 *
 * Getro (search:getro) reads venture funds' portfolio boards for the small-company
 * view, added 2026-10-17.
 *
 * GRB (search:grb) runs with the UK tier: it is a graduate board with almost
 * nothing in Scotland (none in the 14 days to 8 October 2026).
 *
 * Deliberately left out, because they cost money or need Claude:
 *  - Brave (paid past the free credit) and Apify (paid, and rule 10 says ask first)
 *  - Indeed, which is an MCP connector and has no script
 *
 * The steps come from Settings > Where you search (src/lib/harvest-plan.ts) since
 * 2026-12-25. Adzuna's allowance is 200 calls a day, one per title and place. Every script still enforces its
 * own caps, so a step that would overspend refuses rather than spends.
 *
 *   npm run search:harvest                 # everything, IT and Other
 *   npm run search:harvest -- --only it    # one side
 *   npm run search:harvest -- --dry-run    # list the steps, run nothing
 *   npm run search:harvest -- --status     # what the last harvest did
 *   npm run search:harvest -- --step search:boards   # one step only (a quick check)
 *
 * Scheduled by `npm run search:harvest:schedule` (scripts/sources/harvest-task.ps1).
 * Logs go to data/sources/harvest-logs/, the summary to data/sources/.harvest-last.json.
 */
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { C, SOURCES_DIR, has, val } from "./lib";
import { scriptCommand } from "../../src/lib/tasks";
import { APP_DIR } from "../../src/lib/paths";
import { PrismaClient } from "@prisma/client";
import { getHome } from "../../src/lib/home";
import { getCountrySettings } from "../../src/lib/target-countries";
import { planHarvest, type HarvestStep } from "../../src/lib/harvest-plan";
import { deleteOldBraveResults } from "../../src/lib/brave";
import { dailySearchKeys } from "../../src/lib/source-keys";
import type { KeySource } from "../../src/lib/source-key-info";
import { harvestLocked, lockHarvest, unlockHarvest, whyFailed, writeProgress, type HarvestResult } from "../../src/lib/harvest-progress";

/** The file each step runs (under scripts/), so a step needs no npm. Mirrors package.json. */
const SCRIPT_FILES: Record<string, string> = {
  "search:reed": "sources/reed",
  "search:adzuna": "sources/adzuna",
  "search:totaljobs": "sources/totaljobs",
  "search:cwjobs": "sources/totaljobs",
  "search:myjobscotland": "sources/myjobscotland",
  "search:goodmoves": "sources/goodmoves",
  "search:jobsac": "sources/jobsac",
  "search:gradcracker": "sources/gradcracker",
  "search:workday": "sources/workday",
  "search:ats": "sources/ats",
  "search:getro": "sources/getro",
  "search:grb": "sources/grb",
  "search:boards": "sources/boards",
};
/** Flags package.json adds to a script name. */
const STEP_EXTRA: Record<string, string[]> = { "search:cwjobs": ["--site", "cwjobs"] };

type Step = HarvestStep;

const STEP_TIMEOUT_MS = 20 * 60_000;
const LOG_DIR = path.join(SOURCES_DIR, "harvest-logs");
const SUMMARY = path.join(SOURCES_DIR, ".harvest-last.json");
/** The last plan read from the settings, for a run while the database is off. Holds no keys. */
const PLAN = path.join(SOURCES_DIR, ".harvest-plan.json");

/**
 * What to run, from Settings > Where you search. The scheduled task may fire while
 * the database is off (Docker not started yet), so the plan is kept on disk and used then.
 */
async function loadPlan(): Promise<Step[]> {
  const db = new PrismaClient({ log: [] });
  try {
    await db.$queryRaw`select 1`;
    const [home, countries] = await Promise.all([getHome(db), getCountrySettings(db)]);
    const steps = planHarvest(home, countries.targets);
    fs.mkdirSync(SOURCES_DIR, { recursive: true });
    fs.writeFileSync(PLAN, JSON.stringify({ savedAt: new Date().toISOString(), steps }, null, 2));
    return steps;
  } catch {
    try {
      const saved = JSON.parse(fs.readFileSync(PLAN, "utf8")) as { savedAt: string; steps: Step[] };
      console.log(`${C.yellow}The database is not answering, so this uses the plan from ${saved.savedAt.slice(0, 10)}.${C.reset}`);
      return saved.steps.filter((s) => SCRIPT_FILES[s.script]);
    } catch {
      console.error(`${C.red}The database is not answering, and no harvest has run here before to take a plan from.${C.reset}`);
      process.exit(1);
    }
  } finally {
    await db.$disconnect().catch(() => {});
  }
}

/**
 * The job board keys from Settings > Sources, for the boards these steps use. A board
 * with several has them tried first, so one that stopped working does not cost the day's
 * search. With the database off there are none, and web/.env is what is left.
 */
async function loadKeys(steps: Step[]): Promise<Record<string, string>> {
  const boards = (["adzuna", "reed"] as KeySource[]).filter((b) => steps.some((s) => s.script === `search:${b}`));
  if (!boards.length) return {};
  const db = new PrismaClient({ log: [] });
  try {
    const { env, notes } = await dailySearchKeys(db, (await getHome(db)).country, boards);
    for (const n of notes) console.log(`${C.yellow}${n}${C.reset}`);
    return env;
  } catch {
    return {};
  } finally {
    await db.$disconnect().catch(() => {});
  }
}

const label = (s: Step) => [s.script, ...s.args].join(" ");
// eslint-disable-next-line no-control-regex
const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

/** How many adverts a step's file holds. */
function countFound(file: string): number | null {
  try {
    const found = JSON.parse(fs.readFileSync(path.join(SOURCES_DIR, file), "utf8")).candidates;
    return Array.isArray(found) ? found.length : null;
  } catch {
    return null;
  }
}

function status() {
  if (!fs.existsSync(SUMMARY)) {
    console.log("No harvest has run yet.");
    return;
  }
  const s = JSON.parse(fs.readFileSync(SUMMARY, "utf8"));
  const hours = (Date.now() - Date.parse(s.finishedAt)) / 3_600_000;
  console.log(`${C.bold}Last harvest${C.reset} ${s.finishedAt} (${hours.toFixed(1)}h ago), ${s.minutes} min`);
  for (const r of s.results as HarvestResult[]) {
    const mark = r.ok ? `${C.green}ok${C.reset}  ` : `${C.red}FAIL${C.reset}`;
    console.log(`  ${mark} ${r.side.padEnd(5)} ${r.step.padEnd(48)} ${C.dim}${r.file ?? ""}${C.reset}`);
  }
  console.log(`${C.dim}Log: ${s.log}${C.reset}`);
}

async function main() {
  if (has("status")) return status();

  const planned = await loadPlan();
  if (!planned.length) {
    console.error(`${C.red}Nothing to search for yet.${C.reset} Choose your country and job titles in the app: Settings > Where you search.`);
    process.exit(1);
  }

  const only = val("only")?.toUpperCase();
  const one = val("step");
  const steps = planned.filter((s) => (!only || s.side === only) && (!one || label(s) === one || s.script === one));
  if (one && !steps.length) {
    console.error(`No step matches "${one}". The steps: ${[...new Set(planned.map(label))].join(", ")}`);
    process.exit(1);
  }
  if (has("dry-run")) {
    console.log(`${C.bold}Harvest${C.reset} - ${steps.length} steps, nothing run:`);
    for (const s of steps) console.log(`  ${s.side.padEnd(5)} npm run ${label(s)}`);
    return;
  }

  fs.mkdirSync(LOG_DIR, { recursive: true });
  if (harvestLocked()) {
    console.error(`${C.red}A harvest is already running.${C.reset}`);
    process.exit(1);
  }

  const started = new Date();
  const results: HarvestResult[] = [];
  // What the app's search status popup shows.
  const progress = { startedAt: started.toISOString(), steps: steps.map((s) => ({ step: label(s), side: s.side })), results };
  lockHarvest(progress);
  deleteOldBraveResults();

  const log = path.join(LOG_DIR, `harvest-${started.toISOString().slice(0, 16).replace(/[:T]/g, "-")}.log`);
  const write = (s: string) => fs.appendFileSync(log, plain(s) + "\n");
  write(`Harvest started ${started.toISOString()} - ${steps.length} steps`);

  try {
    const keys = await loadKeys(steps);
    for (const s of steps) {
      const t0 = Date.now();
      console.log(`${C.bold}>> ${label(s)}${C.reset}`);
      write(`\n===== ${label(s)} =====`);
      /* Each step's script is run directly - `node --import tsx` in a clone, the
         bundled .cjs in the packaged app (lib/tasks.ts) - never through npm
         and a shell, which the desktop app does not have (2026-11-22). The
         environment is this process's own: started by `npm run search:harvest`
         it already holds web/.env, and started by the app, the server's. */
      const cmd = scriptCommand(SCRIPT_FILES[s.script]);
      const r = spawnSync(cmd.cmd, [...cmd.args, ...(STEP_EXTRA[s.script] ?? []), ...s.args], {
        cwd: APP_DIR,
        // The key chosen above. A key in web/.env was the first one tried.
        env: { ...cmd.env, ...keys },
        encoding: "utf8",
        timeout: STEP_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
      });
      const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
      write(out);
      const written = plain(out).match(/-> (.+\.json)/)?.[1];
      const file = written ? path.basename(written) : null;
      const ok = r.status === 0;
      const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
      results.push({
        step: label(s), side: s.side, ok, exitCode: r.status, seconds: Math.round((Date.now() - t0) / 1000), file,
        found: file ? countFound(file) : null, note: ok ? null : whyFailed(plain(out), timedOut),
      });
      writeProgress(progress);
      console.log(`   ${ok ? `${C.green}ok${C.reset}` : `${C.red}failed (${r.status ?? r.error?.message})${C.reset}`} ${C.dim}${file ?? ""}${C.reset}`);
    }
    // Into the database, for the Collected adverts screen. With the database off this
    // fails and nothing is lost: the screen reads any file it has not seen.
    const load = scriptCommand("harvest-archive");
    const r = spawnSync(load.cmd, [...load.args, "--no-backup"], {
      cwd: APP_DIR, env: load.env, encoding: "utf8", timeout: STEP_TIMEOUT_MS, windowsHide: true,
    });
    write(`\n===== reading the new files into the database =====\n${r.stdout ?? ""}${r.stderr ?? ""}`);
    if (r.status !== 0) console.log(`${C.yellow}The adverts are saved, but could not be read into the database yet. The app does it when you open Collected adverts.${C.reset}`);

    const finished = new Date();
    const summary = {
      startedAt: started.toISOString(),
      finishedAt: finished.toISOString(),
      minutes: Math.round((finished.getTime() - started.getTime()) / 60_000),
      log,
      results,
    };
    fs.writeFileSync(SUMMARY, JSON.stringify(summary, null, 2));
    const failed = results.filter((r) => !r.ok).length;
    write(`\nFinished ${finished.toISOString()} - ${results.length - failed} ok, ${failed} failed`);
    console.log(`\n${C.bold}Done.${C.reset} ${results.length - failed} ok, ${failed} failed, ${summary.minutes} min. Log: ${log}`);
  } finally {
    unlockHarvest();
  }
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
