/**
 * What the browser and the server both know about the job source keys: which values
 * each source needs, and how a saved key is described on screen. Never a key itself.
 * The keys are lib/source-keys.ts.
 */
export const KEY_FIELDS = {
  adzuna: ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"],
  reed: ["REED_API_KEY"],
  brave: ["BRAVE_API_KEY"],
} as const;

export type KeySource = keyof typeof KEY_FIELDS;
export type SourceKeyName = (typeof KEY_FIELDS)[KeySource][number];
export const KEY_SOURCES = Object.keys(KEY_FIELDS) as KeySource[];
export const SOURCE_NAME: Record<KeySource, string> = { adzuna: "Adzuna", reed: "Reed", brave: "Brave" };

/** How often a source's allowance starts again. */
export const LIMIT_PER: Record<KeySource, "day" | "month"> = { adzuna: "day", reed: "day", brave: "month" };

/** The most keys one source may have. */
export const MAX_SOURCE_KEYS = 10;

/** env: set in web/.env. saved: stored in the app. unreadable: stored by another computer. */
export type SourceKeyInfo = {
  id: string;
  name: string;
  /** The key's last four characters, to tell two apart. */
  end: string | null;
  state: "env" | "saved" | "unreadable";
  /** When the source last turned it down. Cleared as soon as it works again. */
  refusedAt: string | null;
  /** Searches made with this key today or this month (LIMIT_PER), and where the app stops. */
  used: number;
  cap: number;
  /** The key is fine and its allowance is used up. The app stops there: only the user moves to another key. */
  limited: boolean;
};
/** In the order they are used: the first is the default. */
export type SourceKeyStatus = Record<KeySource, SourceKeyInfo[]>;

const usable = (k: SourceKeyInfo) => k.state !== "unreadable";
export const hasKey = (s: SourceKeyStatus, source: KeySource) => s[source].some(usable);
/** The key the next search uses: the first that has not been refused. */
export const keyInUse = (keys: SourceKeyInfo[]) => keys.find((k) => usable(k) && !k.refusedAt) ?? null;
export const keyLabel = (k: Pick<SourceKeyInfo, "name" | "end" | "state">) =>
  k.state === "env" ? "Key in web/.env" : k.name || (k.end ? `Key ending ${k.end}` : "Saved key");

/** `text` says it in words. limited: the key is fine, the allowance is used up. unknown: no clear answer. */
export type KeyCheck = { result: "ok" | "refused" | "limited" | "unknown"; text: string };
