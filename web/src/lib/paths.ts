import fs from "fs";
import path from "path";

/**
 * Every place the app keeps something on disk - the one file that knows.
 *
 * Added 2026-11-21 for the packaged desktop app, where nothing may assume it
 * runs inside this repository. Before this, about twenty files each worked a
 * path out for themselves from `process.cwd()/..`, `__dirname/../..` or a
 * hard-coded `G:\8. DB Backups`, and a packaged app would have broken in every
 * one of them.
 *
 * Plain Node only - no Next.js, no Prisma - because the scripts in web/scripts
 * import it too.
 *
 * THREE LAYERS, highest first:
 *   1. The user's choice in Settings > Storage & folders, kept in a small JSON
 *      file on this computer (CONFIG_FILE). Per machine on purpose: a backup
 *      folder on a Windows G: drive means nothing on a Mac, so it must not
 *      travel inside a backup.
 *   2. An environment variable (web/.env, or set by the desktop launcher).
 *   3. A default inside the data folder.
 *
 * Their words for the settings: "give users choice to give there paths for like
 * DB backup".
 */

/** The app's own folder: package.json, scripts/, prisma/. Read-only once packaged. */
export const APP_DIR = path.resolve(process.env.JOBHUNTER_APP_DIR || process.cwd());

/**
 * The data folder: profile/, applications/, content/, docs/, data/. In a clone
 * of the repo it is the repo root (the folder above web/); the desktop app
 * points it at the user's own app-data folder.
 */
export const DATA_ROOT = path.resolve(process.env.JOBHUNTER_HOME || path.join(APP_DIR, ".."));

/** Uploaded job files - a convenience copy; the bytes are in the database. */
export const UPLOAD_ROOT = path.join(DATA_ROOT, "data", "uploads");
/** Raw harvest results from the job sources, and their spend ledgers. */
export const SOURCES_DIR = path.join(DATA_ROOT, "data", "sources");
/**
 * Results that may not be kept: Brave's, deleted after a day (lib/brave.ts). Outside
 * data/sources because every file there is copied into the harvest archive for good.
 */
export const SHORT_LIVED_DIR = path.join(DATA_ROOT, "data", "tmp");
/** The per-computer settings file behind Settings > Storage & folders. */
export const CONFIG_FILE = path.join(DATA_ROOT, "job-hunter.config.json");
/** The key that opens stored API keys. Never in git, never in a backup. */
export const SECRET_FILE = path.resolve(process.env.LLM_SECRET_FILE || path.join(APP_DIR, ".llm-secret"));

/* --------------------------------------------------- the user's choices */

export type LocalSettings = {
  /** Where backups are written. */
  backupDir?: string;
  /** The Word file CVs and letters are built from. */
  cvTemplate?: string;
  /**
   * "HH:MM": run the daily harvest at this time while the app is open
   * (lib/harvest-schedule.ts). Absent: the app never starts one by itself.
   * Per computer on purpose - a backup restored elsewhere must not start one.
   */
  harvestAt?: string;
};

let cache: { mtimeMs: number; value: LocalSettings } | null = null;

/** Read the settings file. Cheap - re-read only when the file changes. */
export function readLocalSettings(): LocalSettings {
  try {
    const st = fs.statSync(CONFIG_FILE);
    if (cache && cache.mtimeMs === st.mtimeMs) return cache.value;
    const value = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) as LocalSettings;
    cache = { mtimeMs: st.mtimeMs, value };
    return value;
  } catch {
    return {};
  }
}

/** Change some settings. `null` removes one, so it falls back to the default. */
export function writeLocalSettings(patch: { [K in keyof LocalSettings]?: string | null }) {
  const next: Record<string, unknown> = { ...readLocalSettings() };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null || v === "") delete next[k];
    else next[k] = v;
  }
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2) + "\n", "utf8");
  cache = null;
  return next as LocalSettings;
}

/** Where a path setting's value came from, so Settings can say so. */
export type PathSource = "settings" | "env" | "default";
export type ResolvedPath = { path: string; from: PathSource };

/** A relative path in the settings file is relative to the data folder. */
const resolveIn = (p: string) => path.resolve(DATA_ROOT, p.trim());

function pick(setting: string | undefined, env: string | undefined, fallback: string): ResolvedPath {
  if (setting?.trim()) return { path: resolveIn(setting), from: "settings" };
  if (env?.trim()) return { path: resolveIn(env), from: "env" };
  return { path: fallback, from: "default" };
}

export const DEFAULT_BACKUP_DIR = path.join(DATA_ROOT, "data", "backups");
export const DEFAULT_CV_TEMPLATE = path.join(DATA_ROOT, "profile", "cv-template.docx");

/** The backup folder: Settings, else BACKUP_DIR, else data/backups. */
export function backupDirInfo(): ResolvedPath {
  return pick(readLocalSettings().backupDir, process.env.BACKUP_DIR, DEFAULT_BACKUP_DIR);
}
export const backupDir = () => backupDirInfo().path;

/** The Word template: Settings, else CV_TEMPLATE, else profile/cv-template.docx. */
export function cvTemplateInfo(): ResolvedPath {
  return pick(readLocalSettings().cvTemplate, process.env.CV_TEMPLATE, DEFAULT_CV_TEMPLATE);
}

/** The template's path, or a plain error saying where to set one. */
export function cvTemplate(): string {
  const { path: p, from } = cvTemplateInfo();
  if (!fs.existsSync(p)) {
    throw new Error(
      from === "default"
        ? `No CV template yet. Choose your Word CV under Settings > Storage & folders (looked for ${p}).`
        : `The CV template set in ${from === "env" ? "CV_TEMPLATE" : "Settings"} does not exist: ${p}`,
    );
  }
  return p;
}

/** A data-folder path as stored in the database: relative, forward slashes. */
export const toDataRelative = (abs: string) => path.relative(DATA_ROOT, abs).split(path.sep).join("/");
