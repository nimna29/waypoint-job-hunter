import { randomUUID } from "crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { claimUsage, keyPrint, markLimited, readUsage, recordRequest, saysLimit } from "../../scripts/sources/lib";
import { adzunaCovers } from "./adzuna-countries";
import { BraveRefused, askBrave, braveBudget } from "./brave";
import { decryptSecret, encryptSecret } from "./llm/secret";
import {
  KEY_FIELDS, KEY_SOURCES, LIMIT_PER, MAX_SOURCE_KEYS, SOURCE_NAME, keyLabel,
  type KeyCheck, type KeySource, type SourceKeyInfo, type SourceKeyName, type SourceKeyStatus,
} from "./source-key-info";
import { SOURCES } from "./sources";

/**
 * The job source keys, typed into Settings > Sources (2026-12-25; Brave a day later;
 * several for each source, 2026-12-26). Until then a key could only go in web/.env,
 * which the desktop app and Docker do not have.
 *
 * Up to ten for each source, in the order they are used: the first is the default, and
 * when a source REFUSES a key (wrong, revoked, expired) the next one takes over.
 *
 * Reaching a LIMIT never moves on to another key by itself. Each key's searches are
 * counted apart, the app shows which one has reached its limit, and the user can make
 * another the default, after a warning. It is theirs to decide because both Brave
 * ("circumvent or bypass rate limits or service limits through any method, including by
 * creating multiple accounts") and Adzuna ("Creation of multiple accounts for a single
 * entity or individual") forbid using several accounts to get more (read 2026-12-26).
 * Do not make it automatic.
 *
 * Stored in one AppState row, encrypted exactly as an AI key is (llm/secret.ts): the
 * database and its backups hold ciphertext, and another computer has to be given the
 * keys again. The browser is told a key's name and last four characters, never the key.
 * A key in web/.env comes before the ones stored here, unless another is made the default.
 *
 * Server only.
 */
export const SOURCE_KEYS_KEY = "source-keys";

type Values = Partial<Record<SourceKeyName, string>>;
/** `values` is ciphertext. */
type Entry = { id: string; name: string; values: Values; refusedAt?: string };
/** The web/.env key has no entry, so its refusal is kept here with a fingerprint: a new key there starts clean. */
type EnvMark = { print: string; refusedAt: string };
/** `first` is the id of the key the user made the default. */
type Stored = { keys: Record<KeySource, Entry[]>; env: Partial<Record<KeySource, EnvMark>>; first: Partial<Record<KeySource, string>> };

type Db = Pick<PrismaClient, "appState">;

const complete = (source: KeySource, v: Values) => KEY_FIELDS[source].every((n) => v[n]);

async function read(db: Db): Promise<Stored> {
  const row = await db.appState.findUnique({ where: { key: SOURCE_KEYS_KEY } }).catch(() => null);
  const v = (row?.value ?? {}) as Partial<Stored> & Values;
  const keys = Object.fromEntries(
    KEY_SOURCES.map((s) => {
      if (Array.isArray(v.keys?.[s])) return [s, v.keys[s]];
      // The first version held one key for each source, by name.
      const values = Object.fromEntries(KEY_FIELDS[s].flatMap((n) => (typeof v[n] === "string" ? [[n, v[n]]] : [])));
      return [s, complete(s, values) ? [{ id: "first", name: "", values }] : []];
    }),
  ) as Stored["keys"];
  return { keys, env: v.env ?? {}, first: v.first ?? {} };
}

async function write(db: Db, next: Stored) {
  const value = next as unknown as Prisma.InputJsonObject;
  await db.appState.upsert({ where: { key: SOURCE_KEYS_KEY }, create: { key: SOURCE_KEYS_KEY, value }, update: { value } });
}

const print = (source: KeySource, v: Values) => keyPrint(...KEY_FIELDS[source].map((n) => v[n]));

function usageOf(source: KeySource, v: Values): Pick<SourceKeyInfo, "used" | "cap" | "limited"> {
  const per = LIMIT_PER[source];
  const b = source === "brave" ? braveBudget(v.BRAVE_API_KEY!) : null;
  const u = readUsage(source, print(source, v));
  const used = b?.used ?? u.dayRequests;
  const cap = b?.cap ?? SOURCES.find((s) => s.id === source)!.cap!.perDay!;
  // What the source itself said holds until its day or month is over.
  const told = (b ? b.limitedAt : u.limitedAt)?.slice(0, per === "day" ? 10 : 7);
  return { used, cap, limited: used >= cap || (!!told && new Date().toISOString().startsWith(told)) };
}

function envValues(source: KeySource): Values | null {
  const v = Object.fromEntries(KEY_FIELDS[source].map((n) => [n, process.env[n]?.trim()]));
  return complete(source, v) ? v : null;
}

function open(source: KeySource, e: Entry): Values | null {
  const v = Object.fromEntries(KEY_FIELDS[source].map((n) => [n, decryptSecret(e.values[n]) ?? undefined]));
  return complete(source, v) ? v : null;
}

/** A key ready to use. Never send one to the browser. */
export type LiveKey = SourceKeyInfo & { values: Values };

function list(s: Stored, source: KeySource): (SourceKeyInfo & { values: Values | null })[] {
  const env = envValues(source);
  const mark = s.env[source];
  const end = (v: Values | null) => v?.[KEY_FIELDS[source].at(-1)!]?.slice(-4) ?? null;
  const keys = [
    ...(env
      ? [{ id: "env", name: "", end: null, state: "env" as const, refusedAt: mark?.print === print(source, env) ? mark.refusedAt : null, ...usageOf(source, env), values: env }]
      : []),
    ...s.keys[source].map((e) => {
      const values = open(source, e);
      const usage = values ? usageOf(source, values) : { used: 0, cap: 0, limited: false };
      return { id: e.id, name: e.name, end: end(values), state: values ? ("saved" as const) : ("unreadable" as const), refusedAt: e.refusedAt ?? null, ...usage, values };
    }),
  ];
  const first = keys.find((k) => k.id === s.first[source]);
  return first ? [first, ...keys.filter((k) => k !== first)] : keys;
}

export async function sourceKeyStatus(db: Db): Promise<SourceKeyStatus> {
  const s = await read(db);
  return Object.fromEntries(
    KEY_SOURCES.map((source) => [source, list(s, source).map(({ values: _, ...info }) => info)]),
  ) as SourceKeyStatus;
}

/**
 * The keys to try, in order: the ones not refused before. When every one has been, only
 * the default, in case it works again - trying all ten each time would spend searches.
 */
export async function keysToTry(db: Db, source: KeySource): Promise<LiveKey[]> {
  const live = list(await read(db), source).flatMap((k) => (k.values ? [{ ...k, values: k.values }] : []));
  const good = live.filter((k) => !k.refusedAt);
  return good.length ? good : live.slice(0, 1);
}

/** Remember that a source turned a key down, or that it works. Writes only when that changes something. */
export async function markKey(db: Db, source: KeySource, key: Pick<LiveKey, "id" | "refusedAt">, refused: boolean) {
  if (!refused && !key.refusedAt) return;
  const s = await read(db);
  const refusedAt = new Date().toISOString();
  if (key.id === "env") {
    const env = envValues(source);
    if (refused && env) s.env[source] = { print: print(source, env), refusedAt };
    else delete s.env[source];
  } else {
    const e = s.keys[source].find((x) => x.id === key.id);
    if (!e) return;
    if (refused) e.refusedAt = refusedAt;
    else delete e.refusedAt;
  }
  await write(db, s);
}

export type AddedKey = { ok: true; key: LiveKey } | { ok: false; error: string };

export async function addSourceKey(db: Db, source: KeySource, given: { name?: string; values: Values }): Promise<AddedKey> {
  const values = Object.fromEntries(KEY_FIELDS[source].map((n) => [n, given.values[n]?.trim()]));
  if (!complete(source, values)) {
    return { ok: false, error: source === "adzuna" ? "Adzuna needs both the Application ID and the Application key." : "Paste the key first." };
  }
  const s = await read(db);
  if (s.keys[source].length >= MAX_SOURCE_KEYS) return { ok: false, error: `${MAX_SOURCE_KEYS} keys is the most for one source. Remove one first.` };
  const same = list(s, source).find((k) => k.values && print(source, k.values) === print(source, values));
  if (same) return { ok: false, error: `That key is already here: ${keyLabel(same)}.` };
  // Searches counted before keys were told apart were made with the key that is already here.
  const before = list(s, source).find((k) => k.values)?.values;
  if (before) claimUsage(source, print(source, before));
  const id = randomUUID();
  s.keys[source].push({
    id,
    name: given.name?.trim() ?? "",
    values: Object.fromEntries(Object.entries(values).map(([n, v]) => [n, encryptSecret(v!)])),
  });
  await write(db, s);
  return { ok: true, key: { ...list(s, source).find((k) => k.id === id)!, values } };
}

/** False when there is no such key, which is what a second press on a stale page gets. */
export async function removeSourceKey(db: Db, source: KeySource, id: string): Promise<boolean> {
  const s = await read(db);
  const left = s.keys[source].filter((e) => e.id !== id);
  if (left.length === s.keys[source].length) return false;
  s.keys[source] = left;
  await write(db, s);
  return true;
}

export async function makeDefaultKey(db: Db, source: KeySource, id: string): Promise<boolean> {
  const s = await read(db);
  const e = s.keys[source].find((x) => x.id === id);
  if (!e && !(id === "env" && envValues(source))) return false;
  // Chosen on purpose, so it is tried again even if it was refused before.
  if (e) delete e.refusedAt;
  else delete s.env[source];
  s.first[source] = id;
  await write(db, s);
  return true;
}

/** One real request, to say whether a key works. It comes off the allowance like any other. */
async function ask(source: KeySource, v: Values, country: string): Promise<KeyCheck> {
  const board = SOURCE_NAME[source];
  const u = usageOf(source, v);
  if (u.used >= u.cap) return { result: "limited", text: `This key has made its ${u.cap} searches ${LIMIT_PER[source] === "day" ? "today" : "this month"}, so it was not tested.` };
  if (source === "brave") {
    try {
      await askBrave(v.BRAVE_API_KEY!, { query: "jobs", country, count: 1 });
      return { result: "ok", text: `Brave accepted the key. ${braveBudget(v.BRAVE_API_KEY!).left} web searches left this month.` };
    } catch (e) {
      if (e instanceof BraveRefused) return { result: e.reason === "key" ? "refused" : "limited", text: e.message };
      return { result: "unknown", text: "Brave could not be reached to test it. Check the internet connection, or try again later." };
    }
  }
  let url: URL;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (source === "adzuna") {
    url = new URL(`https://api.adzuna.com/v1/api/jobs/${(adzunaCovers(country) ? country : "GB").toLowerCase()}/search/1`);
    url.searchParams.set("app_id", v.ADZUNA_APP_ID!);
    url.searchParams.set("app_key", v.ADZUNA_APP_KEY!);
    url.searchParams.set("results_per_page", "1");
  } else {
    url = new URL("https://www.reed.co.uk/api/1.0/search");
    url.searchParams.set("resultsToTake", "1");
    headers.Authorization = `Basic ${Buffer.from(`${v.REED_API_KEY}:`).toString("base64")}`;
  }
  try {
    recordRequest(source, print(source, v));
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    const limited = !r.ok && saysLimit(r.status, await r.text());
    if (r.ok || limited) markLimited(source, print(source, v), limited);
    if (r.ok) return { result: "ok", text: `${board} accepted the key.` };
    if (limited) return { result: "limited", text: `${board} says the limit was reached. Try again tomorrow.` };
    if ([400, 401, 403].includes(r.status)) return { result: "refused", text: `${board} refused the key. Check it was copied in full.` };
    return { result: "unknown", text: `${board} answered ${r.status} when the key was tested. Try again later.` };
  } catch {
    return { result: "unknown", text: `${board} could not be reached to test the key. Check the internet connection.` };
  }
}

/** Try one key and remember the answer. */
export async function checkSourceKey(db: Db, source: KeySource, key: LiveKey, country: string): Promise<KeyCheck> {
  const check = await ask(source, key.values, country);
  if (check.result === "ok" || check.result === "refused") await markKey(db, source, key, check.result === "refused");
  return check;
}

export async function checkSourceKeyById(db: Db, source: KeySource, id: string, country: string): Promise<KeyCheck | null> {
  const k = list(await read(db), source).find((x) => x.id === id);
  if (!k) return null;
  if (!k.values) return { result: "unknown", text: "This key was saved on another computer and cannot be read here. Remove it and add it again." };
  return checkSourceKey(db, source, { ...k, values: k.values }, country);
}

/**
 * The job board keys for the daily search, as environment variables for its scripts. A
 * board with several keys has them tried first, so the search runs on one that works.
 * It never uses Brave, so it is never given that key.
 */
export async function dailySearchKeys(db: Db, country: string, boards: KeySource[]): Promise<{ env: Record<string, string>; notes: string[] }> {
  const env: Record<string, string> = {};
  const notes: string[] = [];
  for (const source of boards.filter((b) => b !== "brave")) {
    const keys = await keysToTry(db, source);
    let use = keys[0];
    if (!use) continue;
    if (keys.length > 1) {
      for (const k of keys) {
        const { result } = await checkSourceKey(db, source, k, country);
        if (result === "refused") {
          notes.push(`${SOURCE_NAME[source]} refused a key: ${keyLabel(k)}`);
          continue;
        }
        use = k;
        break;
      }
    }
    Object.assign(env, use.values);
  }
  return { env, notes };
}
