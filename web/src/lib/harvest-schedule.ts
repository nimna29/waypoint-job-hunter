import { spawn } from "child_process";
import path from "path";
import type { PrismaClient } from "@prisma/client";
import { harvestLocked, readProgress } from "./harvest-progress";
import { nameStep } from "./harvest-plan";
import { APP_DIR, readLocalSettings, writeLocalSettings } from "./paths";
import { plain, runScript, type TaskResult } from "./tasks";
import { readHarvest, type HarvestSummary } from "./sources";

/**
 * The daily harvest, from the app - queue item 9, 2026-11-22. Their words:
 * "users should have a way to schedule that as well through the app ... even
 * there are cli commands, we need to have buttons and options within the app".
 *
 * Two ways to schedule it, chosen in Settings > Sources:
 *
 * - IN THE APP: a timer in the server process (started from src/instrumentation.ts)
 *   runs it at the chosen time while the app is open, and catches up when the
 *   app opens after that time if today's has not run. Works everywhere: a
 *   clone, the desktop app, Docker. Stored per computer (harvestAt in
 *   job-hunter.config.json), never in the database, so a backup restored on
 *   another computer does not start harvesting there.
 * - WINDOWS TASK SCHEDULER: the existing JobHunter-Harvest task
 *   (scripts/sources/harvest-task.ps1), which also runs while the app is
 *   closed. Offered only in a clone on Windows - it runs `npm run`.
 *
 * Run now starts one immediately. A harvest only collects into data/sources;
 * nothing reaches the board until it is scored and imported.
 */

const TASK_NAME = "JobHunter-Harvest";
const HOURS = 3_600_000;

export const AT_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

type Global = { __waypointHarvest?: { run?: Promise<TaskResult>; timer?: NodeJS.Timeout; lastResult?: TaskResult & { at: string } } };
const g = globalThis as Global;
const state = (g.__waypointHarvest ??= {});

/** Running, whoever started it - or started by the app a moment ago. */
export function harvestRunning(): boolean {
  return Boolean(state.run) || harvestLocked();
}

/** Start a harvest in the background. Refuses while one is running. */
export function startHarvest(): { started: boolean; reason?: string } {
  if (harvestRunning()) return { started: false, reason: "A harvest is already running." };
  // Every step is a long network crawl; three hours is the harvest's own ceiling.
  state.run = runScript("sources/harvest", [], 3 * HOURS).then((r) => {
    state.lastResult = { ...r, at: new Date().toISOString() };
    state.run = undefined;
    return r;
  });
  return { started: true };
}

/** Today's scheduled moment for "HH:MM", in this computer's local time. */
function todayAt(at: string, now: Date): Date {
  const [h, m] = at.split(":").map(Number);
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  return d;
}

/** Due: past today's time, and the last harvest started before it. */
export function harvestDue(at: string, last: HarvestSummary | null, now = new Date()): boolean {
  const t = todayAt(at, now);
  if (now < t) return false;
  return !last || Date.parse(last.startedAt) < t.getTime();
}

export function nextInAppRun(at: string | null, last: HarvestSummary | null, now = new Date()): string | null {
  if (!at) return null;
  if (harvestDue(at, last, now)) return now.toISOString();
  const t = todayAt(at, now);
  if (t <= now) t.setDate(t.getDate() + 1);
  return t.toISOString();
}

/** Called once per server process (src/instrumentation.ts). */
export function startHarvestScheduler() {
  if (state.timer) return;
  const tick = async () => {
    try {
      const at = readLocalSettings().harvestAt;
      if (!at || !AT_PATTERN.test(at) || harvestRunning()) return;
      if (harvestDue(at, await readHarvest())) {
        console.log(`[harvest] the daily harvest is due (${at}) - starting it`);
        startHarvest();
      }
    } catch (e) {
      console.error("[harvest] scheduler check failed", e);
    }
  };
  // A minute after start (the app opening late catches up), then every five.
  setTimeout(tick, 60_000).unref?.();
  state.timer = setInterval(tick, 5 * 60_000);
  state.timer.unref?.();
}

export function setInAppTime(at: string | null) {
  if (at !== null && !AT_PATTERN.test(at)) throw new Error("Use a 24-hour time, e.g. 19:00.");
  writeLocalSettings({ harvestAt: at });
}

/* ----------------------------------------------------- Windows Task Scheduler */

export type WindowsTask =
  | { supported: false; why: string }
  | {
      supported: true;
      registered: boolean;
      state?: string;
      at?: string | null;
      nextRun?: string | null;
      lastRun?: string | null;
      lastResult?: number | null;
      /** The folder the task runs `npm run search:harvest` in. */
      folder?: string | null;
      /** True when that folder is not this copy of the app. */
      elsewhere?: boolean;
    };

export function windowsTaskSupport(): string | null {
  if (process.platform !== "win32") return "Windows Task Scheduler is only on Windows.";
  if (process.env.JOBHUNTER_SCRIPTS_DIR) return "The installed app schedules the harvest itself - use In the app.";
  return null;
}

function powershell(args: string[], timeoutMs = 30_000): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", ...args], {
      cwd: APP_DIR,
      windowsHide: true,
    });
    let out = "";
    child.stdout.on("data", (b: Buffer) => (out += b.toString()));
    child.stderr.on("data", (b: Buffer) => (out += b.toString()));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: null, out: e.message });
    });
  });
}

/* A fixed script - nothing from a request reaches it. Dates as ISO, or null. */
const STATUS_PS = `
$t = Get-ScheduledTask -TaskName '${TASK_NAME}' -ErrorAction SilentlyContinue
if (-not $t) { '{"registered":false}'; exit 0 }
$i = Get-ScheduledTaskInfo -TaskName '${TASK_NAME}'
$iso = { param($d) if ($d -and $d.Year -gt 2000) { $d.ToUniversalTime().ToString('o') } else { $null } }
$start = $t.Triggers | Select-Object -First 1 -ExpandProperty StartBoundary
[pscustomobject]@{
  registered = $true
  state = "$($t.State)"
  at = if ($start) { ([datetime]$start).ToString('HH:mm') } else { $null }
  nextRun = & $iso $i.NextRunTime
  lastRun = if ($i.LastTaskResult -eq 267011) { $null } else { & $iso $i.LastRunTime }
  lastResult = if ($i.LastTaskResult -eq 267011) { $null } else { $i.LastTaskResult }
  folder = ($t.Actions | Select-Object -First 1).WorkingDirectory
} | ConvertTo-Json -Compress
`;

export async function windowsTaskStatus(): Promise<WindowsTask> {
  const why = windowsTaskSupport();
  if (why) return { supported: false, why };
  const r = await powershell(["-Command", STATUS_PS]);
  try {
    const j = JSON.parse(r.out.trim().split(/\r?\n/).pop() ?? "");
    if (!j.registered) return { supported: true, registered: false };
    const folder = typeof j.folder === "string" ? j.folder : null;
    return {
      supported: true,
      registered: true,
      state: j.state,
      at: j.at,
      nextRun: j.nextRun,
      lastRun: j.lastRun,
      lastResult: j.lastResult,
      folder,
      elsewhere: folder ? path.resolve(folder).toLowerCase() !== path.resolve(APP_DIR).toLowerCase() : false,
    };
  } catch {
    return { supported: false, why: `Could not read the scheduled task: ${r.out.trim().slice(0, 200)}` };
  }
}

/** Register (or move to this copy and this time) the task, or remove it with null. */
export async function setWindowsTask(at: string | null): Promise<{ ok: boolean; output: string }> {
  const why = windowsTaskSupport();
  if (why) return { ok: false, output: why };
  if (at !== null && !AT_PATTERN.test(at)) return { ok: false, output: "Use a 24-hour time, e.g. 19:00." };
  const script = path.join(APP_DIR, "scripts", "sources", "harvest-task.ps1");
  const r = await powershell(["-File", script, ...(at ? ["-At", at] : ["-Remove"])], 60_000);
  return { ok: r.code === 0, output: r.out.trim() };
}

export type HarvestStatus = {
  running: boolean;
  last: HarvestSummary | null;
  /** How the last run the app started ended, while this server has been up. */
  lastAppRun: { ok: boolean; at: string; tail: string } | null;
  inApp: { at: string | null; next: string | null };
  windowsTask: WindowsTask;
};

export async function harvestStatus(): Promise<HarvestStatus> {
  const [last, windowsTask] = await Promise.all([readHarvest(), windowsTaskStatus()]);
  const at = readLocalSettings().harvestAt ?? null;
  const r = state.lastResult;
  return {
    running: harvestRunning(),
    last,
    lastAppRun: r ? { ok: r.ok, at: r.at, tail: r.output.replace(/\u001b\[[0-9;]*m/g, "").trim().split("\n").slice(-3).join("\n") } : null,
    inApp: { at, next: nextInAppRun(at, last) },
    windowsTask,
  };
}

/** The search status popup (components/harvest-progress.tsx). */
export type HarvestView = {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  /** The steps of the run going on now, or of the last one. Empty while a run is starting. */
  steps: {
    name: string;
    side: string;
    state: "done" | "failed" | "running" | "waiting";
    found: number | null;
    note: string | null;
  }[];
  /** Adverts nobody had seen before this run. */
  fresh: number;
  /** How long the last run took. */
  lastMinutes: number | null;
  /** The app started a run and it stopped before finishing. */
  problem: string | null;
};

export async function harvestView(db: Pick<PrismaClient, "harvestAdvert">): Promise<HarvestView> {
  const running = harvestRunning();
  const now = running ? readProgress() : null;
  const last = await readHarvest();
  const shown = running ? now : last;
  const results = shown?.results ?? [];
  const steps = now?.steps ?? results;
  const since = shown ? new Date(shown.startedAt) : null;
  const until = !running && last ? new Date(last.finishedAt) : undefined;
  const mine = state.lastResult;
  const stopped = !running && mine && !mine.ok && (!last || mine.at > last.finishedAt) ? mine : null;
  return {
    running,
    startedAt: shown?.startedAt ?? null,
    finishedAt: running ? null : last?.finishedAt ?? null,
    steps: steps.map((s, i) => {
      const { source, pass } = nameStep(s.step);
      const r = results[i];
      return {
        name: pass ? `${source} - ${pass}` : source,
        side: s.side,
        state: r ? (r.ok ? "done" : "failed") : i === results.length ? "running" : "waiting",
        found: r?.found ?? null,
        note: r?.note ?? null,
      };
    }),
    // lastSeenAt is the indexed one, and is never before firstSeenAt.
    fresh: since ? await db.harvestAdvert.count({ where: { lastSeenAt: { gte: since }, firstSeenAt: { gte: since, lte: until } } }) : 0,
    lastMinutes: last?.minutes ?? null,
    problem: stopped ? plain(stopped.output).split("\n").pop()?.slice(0, 200) || "It stopped without saying why." : null,
  };
}
