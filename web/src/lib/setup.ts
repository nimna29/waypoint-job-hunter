import fs from "fs";
import path from "path";
import { prisma } from "@/lib/db";
import { getProfile } from "@/lib/profile";
import { DATA_ROOT, backupDirInfo, cvTemplateInfo } from "@/lib/paths";
import { listProviders } from "@/lib/llm/providers";
import { getHome, readyToSearch } from "@/lib/home";
import { SETUP_FILES, isStarter, type SetupFileKey, type SetupStatus, type StepId } from "@/lib/setup-shared";

/**
 * Settings > Setup, the server half - where each step's answer lives and
 * whether it has been given. Added 2026-11-22, the first item of the public-app
 * queue: "a step-by-step in-app setup that creates every profile file, takes
 * the CV and template uploads, and says plainly which parts need a capable
 * model".
 *
 * Nothing here is new storage. Every step writes to the place the rest of the
 * app already reads: the name to Settings > Profile, the Word CV to the
 * template path (lib/paths.ts), the text steps to profile/*.md in the
 * data folder (read by the chat's context, the CV build and a Claude Code
 * session alike), the backup folder to Settings > Storage & folders. So a step
 * done here or by hand looks the same, and Setup only reports what it finds.
 */

/** AppState key: Setup hidden from the dashboard, steps confirmed as they are, and the first-run screen seen. */
export const SETUP_KEY = "setup";
export type SetupState = { dismissed?: boolean; confirmed?: StepId[]; welcomed?: boolean };

export async function getSetupState(): Promise<SetupState> {
  const row = await prisma.appState.findUnique({ where: { key: SETUP_KEY } }).catch(() => null);
  const v = (row?.value ?? {}) as SetupState;
  return { dismissed: v.dismissed === true, confirmed: Array.isArray(v.confirmed) ? v.confirmed : [], welcomed: v.welcomed === true };
}

export async function setSetupState(patch: { dismissed?: boolean; confirm?: StepId; welcomed?: boolean }): Promise<SetupState> {
  const cur = await getSetupState();
  const next: SetupState = {
    dismissed: patch.dismissed ?? cur.dismissed,
    confirmed: patch.confirm ? [...new Set([...(cur.confirmed ?? []), patch.confirm])] : cur.confirmed,
    welcomed: patch.welcomed ?? cur.welcomed,
  };
  await prisma.appState.upsert({
    where: { key: SETUP_KEY },
    create: { key: SETUP_KEY, value: next },
    update: { value: next },
  });
  return next;
}

/**
 * Whether to open on the first-run screen (/welcome) instead of the board: a
 * database nobody has used. Anything already there - a name, a job, a saved
 * search, a restored backup - means it has been, and so does having seen or
 * skipped the screen once.
 */
export async function needsWelcome(): Promise<boolean> {
  const [state, profile, home, job] = await Promise.all([
    getSetupState(),
    getProfile(prisma),
    getHome(prisma),
    prisma.job.findFirst({ select: { id: true } }),
  ]);
  return !state.welcomed && !state.dismissed && !profile.name.trim() && !home.saved && !job;
}

/* --------------------------------------------------------------- the files */

export type SetupFile = {
  key: SetupFileKey;
  text: string;
  /** Where the text came from: the file on disk, the vault copy in the database, or nothing yet. */
  source: "disk" | "vault" | "none";
};

const abs = (key: SetupFileKey) => path.join(DATA_ROOT, SETUP_FILES[key].path);

/** The disk copy (newest), else the vault copy - the same order as the chat's readRepoFile. */
export async function readSetupFile(key: SetupFileKey): Promise<SetupFile> {
  try {
    return { key, text: await fs.promises.readFile(abs(key), "utf8"), source: "disk" };
  } catch {
    const doc = await prisma.doc.findUnique({ where: { path: SETUP_FILES[key].path } }).catch(() => null);
    if (doc && !doc.deletedAt && doc.kind === "text" && doc.text != null) return { key, text: doc.text, source: "vault" };
    return { key, text: "", source: "none" };
  }
}

/**
 * Save a text step to disk, where every reader looks first. The vault copy
 * catches up at the next Back up DB, as for any file edited by hand.
 */
export async function writeSetupFile(key: SetupFileKey, text: string): Promise<SetupFile> {
  const file = abs(key);
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const body = text.replace(/\r\n/g, "\n").replace(/\s+$/, "") + "\n";
  await fs.promises.writeFile(file, body, "utf8");
  return { key, text: body, source: "disk" };
}

/* -------------------------------------------------------------- the status */

/** Every step and whether it is done - read fresh each time, from where the answers live. */
export async function setupStatus(): Promise<SetupStatus> {
  const [profile, home, state, providers, evidence, rules, other, voice] = await Promise.all([
    getProfile(prisma),
    getHome(prisma),
    getSetupState(),
    listProviders().catch(() => []),
    readSetupFile("evidence"),
    readSetupFile("rules"),
    readSetupFile("other"),
    readSetupFile("voice"),
  ]);
  const template = cvTemplateInfo();
  const backup = backupDirInfo();
  const confirmed = new Set(state.confirmed);
  const written = (f: SetupFile) => f.text.trim().length > 0 && !isStarter(f.key, f.text);
  const usable = providers.filter((p) => p.enabled && (p.hasKey || p.local));

  const done: Record<StepId, boolean> = {
    you: profile.name.trim().length > 0,
    search: readyToSearch(home),
    cv: fs.existsSync(template.path),
    evidence: written(evidence),
    rules: written(rules),
    // Optional: only for someone who uses the Other side of the board.
    other: written(other) || confirmed.has("other"),
    // Optional: a starter left as it is still counts, once they have looked.
    voice: written(voice) || confirmed.has("voice"),
    ai: usable.length > 0 || confirmed.has("ai"),
    backups: backup.from !== "default" || confirmed.has("backups"),
  };
  const ids = Object.keys(done) as StepId[];
  return {
    done,
    count: ids.filter((id) => done[id]).length,
    total: ids.length,
    complete: ids.every((id) => done[id]),
    dismissed: state.dismissed === true,
  };
}
