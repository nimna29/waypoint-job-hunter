import type { PrismaClient } from "@prisma/client";
import { advertId, normaliseUrl, privateHost } from "./advert-url";
import { BRAVE_QUERY_MAX, BraveRefused, askBrave, braveBudget, braveToday, type BraveBudget, type BraveResult } from "./brave";
import { getHome } from "./home";
import { keysToTry, markKey } from "./source-keys";

/**
 * Web search for a connected agent, on the user's own Brave key - 2026-12-26. Until
 * then Brave worked only from a copy of the source with the key in web/.env, so
 * nobody with the desktop app or Docker could use it.
 *
 * It is a tool for an agent and not part of the daily search because Brave answers
 * with links, not adverts: something has to open each one and judge it.
 *
 * NOTHING BRAVE RETURNS IS SAVED. Its terms allow only the storage a request needs,
 * so the links are held in memory for a few hours and never written to a file or
 * the database. What reaches the board is read from the employer's own page.
 *
 * Server only.
 */

/** An agent can loop. This many a day leaves a month's allowance for the rest of the month. */
export const WEB_SEARCH_DAY_CAP = 100;

const KEEP_MS = 6 * 3_600_000;
const KEEP_MAX = 4000;

/* The links a search returned, so that only those can be opened (openFoundLink). On
   globalThis because a development reload would otherwise forget them. */
const store = globalThis as unknown as { waypointFoundLinks?: Map<string, { url: string; at: number }> };
const found = (store.waypointFoundLinks ??= new Map());

function remember(url: string) {
  const now = Date.now();
  for (const [k, v] of found) if (now - v.at > KEEP_MS || found.size > KEEP_MAX) found.delete(k);
  found.set(normaliseUrl(url), { url, at: now });
}

/**
 * The address to open for a link an agent asks about, or null when no search returned
 * it. An advert is written by a stranger and can talk an agent into opening an address
 * with the user's details in it, so the address opened is always the one Brave gave,
 * never the one the agent typed.
 */
export function foundLink(url: string): string | null {
  const hit = found.get(normaliseUrl(url));
  return hit && Date.now() - hit.at <= KEEP_MS ? hit.url : null;
}

export type WebResult = {
  title: string;
  link: string;
  snippet: string;
  age: string | null;
  /** Set when there is nothing to do: the user has this job, or has said no to it. */
  already: "on the board" | "hidden by the user" | null;
};

type Db = PrismaClient;

export type WebSearch =
  | { ok: true; query: string; results: WebResult[]; budget: BraveBudget }
  | { ok: false; error: string };

export async function searchWeb(
  db: Db,
  q: { query: string; sites?: string[]; days?: number; country?: string; language?: string },
): Promise<WebSearch> {
  const keys = await keysToTry(db, "brave");
  if (!keys.length) {
    return {
      ok: false,
      error:
        "Web search is not set up: it needs the user's own Brave Search key, which they can add in the app under Settings > Sources. Use a web search tool of your own if you have one, and tell the user.",
    };
  }
  const sites = q.sites?.length ? ` (${q.sites.map((s) => `site:${s}`).join(" OR ")})` : "";
  const query = q.query.trim() + sites;
  if (query.length > BRAVE_QUERY_MAX) return { ok: false, error: `That is ${query.length} characters with the sites added; Brave takes ${BRAVE_QUERY_MAX}. Use fewer words or sites.` };

  if (braveToday() >= WEB_SEARCH_DAY_CAP) {
    return { ok: false, error: `Today's ${WEB_SEARCH_DAY_CAP} web searches are used up. The app stops there so one day cannot use the month's allowance.` };
  }

  const country = q.country ?? (await getHome(db)).country;
  let raw: BraveResult[] | null = null;
  let used = keys[0].values.BRAVE_API_KEY!;
  // The next key only when this one is refused, never when a limit is reached (lib/source-keys.ts).
  for (const [i, k] of keys.entries()) {
    used = k.values.BRAVE_API_KEY!;
    const b = braveBudget(used);
    if (b.left <= 0) return { ok: false, error: `This month's ${b.cap} web searches are used up. They start again next month. The user can see this in the app under Settings > Sources.` };
    try {
      raw = await askBrave(used, { query, days: q.days, country, language: q.language });
      await markKey(db, "brave", k, false);
      break;
    } catch (e) {
      const refused = e instanceof BraveRefused && e.reason === "key";
      if (refused) await markKey(db, "brave", k, true);
      if (!refused || i === keys.length - 1) return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (!raw) return { ok: false, error: "Brave did not answer." };
  const links = raw.filter((r) => {
    try {
      const u = new URL(r.url);
      return /^https?:$/.test(u.protocol) && !privateHost(u.hostname);
    } catch {
      return false;
    }
  });
  const [jobs, hidden] = links.length
    ? await Promise.all([
        db.job.findMany({ where: { applyUrl: { not: null } }, select: { applyUrl: true } }),
        db.harvestAdvert.findMany({ where: { hiddenAt: { not: null } }, select: { url: true } }),
      ])
    : [[], []];
  const onBoard = new Set(jobs.flatMap((j) => (j.applyUrl ? [advertId(j.applyUrl)] : [])));
  const no = new Set(hidden.map((h) => advertId(h.url)));

  return {
    ok: true,
    query,
    results: links.map((r) => {
      remember(r.url);
      const id = advertId(r.url);
      return {
        title: r.title,
        link: r.url,
        snippet: r.description,
        age: r.age ?? r.page_age ?? null,
        already: onBoard.has(id) ? "on the board" : no.has(id) ? "hidden by the user" : null,
      };
    }),
    budget: braveBudget(used),
  };
}

