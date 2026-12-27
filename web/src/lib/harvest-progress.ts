import fs from "fs";
import path from "path";
import { SOURCES_DIR } from "./paths";

/**
 * What a harvest is doing while it runs - 2026-12-26, for the search status popup.
 * scripts/sources/harvest.ts writes it as it goes, whoever started it (Search now,
 * Run now, a schedule or a terminal), and lib/harvest-schedule.ts reads it. The last
 * finished run stays in .harvest-last.json, as before.
 */
export type HarvestResult = {
  /** The command: "search:reed --preset uk". lib/harvest-plan.ts nameStep() puts it in words. */
  step: string;
  side: string;
  ok: boolean;
  exitCode?: number | null;
  seconds?: number;
  file: string | null;
  /** Adverts it returned, ones seen before included. Runs before 2026-12-26 have none of the last two. */
  found?: number | null;
  /** Why it did not work, in plain words. */
  note?: string | null;
};

export type HarvestProgress = {
  startedAt: string;
  steps: { step: string; side: string }[];
  /** One per step done, in order: the step running now is steps[results.length]. */
  results: HarvestResult[];
};

const LOCK = path.join(SOURCES_DIR, ".harvest.lock");
const PROGRESS = path.join(SOURCES_DIR, ".harvest-now.json");
const HOURS = 3_600_000;

/**
 * Is a harvest running? Its lock file names its process, so one left behind by a
 * computer that was switched off counts for nothing. Three hours is the harvest's
 * own ceiling, in case the number now belongs to another program.
 */
export function harvestLocked(): boolean {
  try {
    if (Date.now() - fs.statSync(LOCK).mtimeMs >= 3 * HOURS) return false;
    process.kill(Number(fs.readFileSync(LOCK, "utf8")), 0);
    return true;
  } catch (e) {
    // Alive, but not ours to signal.
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readProgress(): HarvestProgress | null {
  try {
    return JSON.parse(fs.readFileSync(PROGRESS, "utf8")) as HarvestProgress;
  } catch {
    return null;
  }
}

export function writeProgress(p: HarvestProgress) {
  fs.writeFileSync(PROGRESS, JSON.stringify(p));
}

/** The harvest's own: progress first, so nobody sees the lock beside the last run's progress. */
export function lockHarvest(p: HarvestProgress) {
  writeProgress(p);
  fs.writeFileSync(LOCK, String(process.pid));
}

export function unlockHarvest() {
  fs.rmSync(LOCK, { force: true });
  fs.rmSync(PROGRESS, { force: true });
}

/** Why a step failed, for somebody who will never open the log. `output` has no colour codes. */
export function whyFailed(output: string, timedOut = false): string {
  if (timedOut) return "It took too long and was stopped.";
  if (/(API_KEY|APP_ID|APP_KEY)\b.* is not set/.test(output)) return "It needs a free key. Add it under Settings, Sources.";
  if (/rejected the (API key|credentials)/.test(output)) return "The key was not accepted. Check it under Settings, Sources.";
  if (/free allowance used up/.test(output)) return "The key has reached its limit for now. See Settings, Sources.";
  if (/human check/.test(output)) return "The site asked for a human check, so it could not be read.";
  if (/\b(401|403|429)\b/.test(output)) return "The site refused to be read.";
  if (/fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|aborted due to timeout/.test(output)) return "The site could not be reached.";
  return output.split("\n").map((l) => l.trim()).filter(Boolean).pop()?.slice(0, 160) ?? "It stopped without saying why.";
}
