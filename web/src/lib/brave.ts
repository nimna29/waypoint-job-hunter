import fs from "fs";
import path from "path";
import { keyPrint, markLimited, readUsage, recordRequest, remaining, stripHtml, type Caps } from "../../scripts/sources/lib";
import { SHORT_LIVED_DIR } from "./paths";

/**
 * One request to the Brave Search API, and the allowance that limits it. Shared by
 * `npm run search:brave` and the agent tool (lib/web-search.ts), so a search is
 * counted once however it was started.
 *
 * Brave's Search plan costs $5 per 1,000 requests and every account gets $5 of free
 * credit a month, so the first 1,000 a month are free. It is prepaid: past the
 * credit a request is refused unless the account has bought more. The cap sits
 * under 1,000 so that nobody's own credit is spent without them choosing to.
 */
const API = "https://api.search.brave.com/res/v1/web/search";
/**
 * Where a key's searches are counted. Each key has its own allowance, so the count is
 * kept by key; BRAVE_API_KEY_2, which only `npm run search:brave` reads, has had a file
 * of its own since October 2026, and keeps it if the same key is added in the app.
 */
const braveCount = (key: string) =>
  [key.trim() === process.env.BRAVE_API_KEY_2?.trim() ? "brave2" : "brave", keyPrint(key.trim())] as const;
export const BRAVE_FREE_MONTHLY = 1000;

export const BRAVE_CAPS: Caps = {
  /** 100 requests of headroom, in case Brave counts something the app does not see. */
  perMonth: Number(process.env.BRAVE_MONTHLY_CAP ?? BRAVE_FREE_MONTHLY - 100),
  perRun: Number(process.env.BRAVE_RUN_CAP ?? 60),
};

/** The countries Brave can rank results for. Anywhere else is searched worldwide. */
const COUNTRIES = new Set(
  "AR AU AT BE BR CA CL DK FI FR DE GR HK IN ID IT JP KR MY MX NL NZ NO CN PL PT PH RU SA ZA ES SE CH TW TR GB US".split(" "),
);
export const braveCountry = (code: string) => (COUNTRIES.has(code.toUpperCase()) ? code.toUpperCase() : "ALL");

/** Brave's longest query, in characters. */
export const BRAVE_QUERY_MAX = 400;

export type BraveResult = { title: string; url: string; description: string; age?: string; page_age?: string };

/** Brave turned the request down, and another with this key will not help: the key is wrong or revoked, or the account's credit is used up. */
export class BraveRefused extends Error {
  constructor(message: string, readonly reason: "key" | "credit") {
    super(message);
  }
}

/** Brave's codes: past day, week, month or year. */
export function freshnessFor(days: number): string | undefined {
  if (days <= 1) return "pd";
  if (days <= 7) return "pw";
  if (days <= 31) return "pm";
  if (days <= 365) return "py";
  return undefined;
}

export async function askBrave(
  key: string,
  q: { query: string; days?: number; country?: string; language?: string; count?: number },
): Promise<BraveResult[]> {
  const url = new URL(API);
  url.searchParams.set("q", q.query);
  url.searchParams.set("count", String(q.count ?? 20));
  url.searchParams.set("country", braveCountry(q.country ?? "GB"));
  url.searchParams.set("search_lang", q.language ?? "en");
  url.searchParams.set("safesearch", "off");
  const freshness = q.days ? freshnessFor(q.days) : undefined;
  if (freshness) url.searchParams.set("freshness", freshness);

  // Counted before it is made: a failed request can still be charged for.
  const [ledger, print] = braveCount(key);
  recordRequest(ledger, print);
  const res = await fetch(url, {
    headers: { Accept: "application/json", "Accept-Encoding": "gzip", "X-Subscription-Token": key },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 500);
    // A wrong key is a 422 with this code, not a 401 (checked 2026-12-26).
    if (res.status === 401 || res.status === 403 || body.includes("SUBSCRIPTION_TOKEN_INVALID")) {
      throw new BraveRefused("Brave refused the key. Check it was copied in full and that the Search plan is active.", "key");
    }
    if (res.status === 402) {
      markLimited(ledger, print, true);
      throw new BraveRefused("Brave says this key's account has no credit left this month.", "credit");
    }
    if (res.status === 429) throw new Error("Brave says the limit was reached (429). Wait a moment, or until the free credit renews next month.");
    throw new Error(`Brave answered ${res.status}: ${body.slice(0, 200)}`);
  }
  markLimited(ledger, print, false);
  const json = (await res.json()) as { web?: { results?: BraveResult[] } };
  return (json.web?.results ?? []).map((r) => ({ ...r, title: stripHtml(r.title), description: stripHtml(r.description) }));
}

export type BraveBudget = { used: number; cap: number; left: number };

/** What one key has used this month, and has left. */
export function braveBudget(key: string): BraveBudget & { limitedAt: string | null } {
  const [ledger, print] = braveCount(key);
  const u = readUsage(ledger, print);
  return { used: u.monthRequests, cap: BRAVE_CAPS.perMonth!, left: remaining(ledger, BRAVE_CAPS, print), limitedAt: u.limitedAt ?? null };
}

/** Today's web searches with every key together. */
export const braveToday = () => readUsage("brave").dayRequests + readUsage("brave2").dayRequests;

/* ------------------------------------------------------- results on disk */

const RESULTS_KEPT_MS = 24 * 3600_000;

/**
 * Delete the results `npm run search:brave` wrote more than a day ago. Brave's terms
 * forbid storing its results "other than transient storage", so a file lives long
 * enough to be gone through and no longer. Runs at the start of every Brave search and
 * daily harvest, and every hour while the app is open.
 *
 * Only this one folder and these file names, so nothing else can be caught by it.
 * Older files, from before this was added (2026-12-26), are in data/sources and are left alone.
 */
export function deleteOldBraveResults(now = Date.now()): number {
  let gone = 0;
  let names: string[] = [];
  try {
    names = fs.readdirSync(SHORT_LIVED_DIR);
  } catch {
    return 0; // No search has been run yet.
  }
  for (const name of names.filter((n) => /^brave-.+\.json$/.test(n))) {
    const file = path.join(SHORT_LIVED_DIR, name);
    try {
      if (now - fs.statSync(file).mtimeMs < RESULTS_KEPT_MS) continue;
      fs.rmSync(file);
      gone++;
    } catch {
      // Open in another program. The next pass gets it.
    }
  }
  return gone;
}
