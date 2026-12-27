/**
 * Record an Apify run.
 *
 * Every other source in this project is a script, so its ledger writes itself.
 * Apify is different: Claude calls it through MCP, so nothing in this repo sits
 * between the request and the bill. This script is the substitute - Claude runs
 * it immediately after every Apify call, and the /settings/sources page reads it.
 *
 *   npm run apify:record -- --actor cheap_scraper/x --results 100 --cost 0.30
 *   npm run apify:record -- --actor curious_coder/y --results 40 --cu 0.3
 *   npm run apify:record -- --status
 *
 * The Apify free plan gives $5 of platform credit a month at $0.20 per compute
 * unit, plus each actor's own per-event fee. Runs stop when the credit is gone
 * rather than billing a card, so the risk here is a wasted month rather than a
 * surprise charge - but a wasted month still costs them a month of searching.
 *
 * PREFER --cost, AND TAKE THE NUMBER FROM THE BILLING PAGE, NOT FROM ARITHMETIC.
 * Estimating it from the actor's price list got the first run wrong by 2.3x, for
 * two reasons that are easy to miss:
 *
 *   1. "Actor Start" is charged ONE EVENT PER GB OF ALLOCATED MEMORY, not once
 *      per run. A 4 GB default allocation makes a $0.05 start fee cost $0.20.
 *      Pass a small `memory` in callOptions to keep this down.
 *   2. Result events count EVERY item the actor scraped, not the deduplicated
 *      rows you get back. `saveOnlyUniqueItems` shrinks the dataset you read;
 *      it does not shrink the bill.
 *
 * console.apify.com/billing -> the current month -> Actors -> Pay per event.
 */
import fs from "fs";
import path from "path";
import { C, SOURCES_DIR, has, num, val } from "./lib";

const LEDGER = path.join(SOURCES_DIR, ".usage-apify.json");

/**
 * ⚠️ APIFY'S BILLING PERIOD IS NOT A CALENDAR MONTH.
 *
 * It runs from the day the account was opened - here the 11th to the 10th. This
 * ledger used to bucket by calendar month, which put the runs of 1 to 10
 * September into the same pot as the ones after the 11th - so it read $5.31
 * against Apify's actual $3.19 on 2026-09-21 and declared the credit spent
 * when a third of it was still there. Buckets now run anchor-day to anchor-day.
 *
 *   APIFY_BILLING_ANCHOR_DAY=11     the day the period renews
 */
const ANCHOR_DAY = Math.min(28, Math.max(1, Number(process.env.APIFY_BILLING_ANCHOR_DAY ?? 11)));

/**
 * The period's Apify allowance, from console.apify.com/billing.
 *
 * **The free plan is $5 and that is what this reverts to.** Apify granted
 * bonus credit for the 11 Sep to 10 Oct 2026 period only, taking it to $10, and
 * it drops back afterwards. So the override is dated:
 * past `APIFY_CREDIT_UNTIL` it falls back to $5 on its own and nobody has to
 * remember to change it.
 *
 *   APIFY_MONTHLY_CREDIT_USD=10
 *   APIFY_CREDIT_UNTIL=2026-10-10   the last day that figure applies
 *
 * ⚠️ THIS LEDGER IS AN ESTIMATE AND THE BILLING PAGE IS THE TRUTH. A run
 * recorded from arithmetic rather than from console.apify.com/billing is a
 * guess. When the two disagree, believe Apify.
 */
const BASE_CREDIT_USD = 5;
function creditForToday(): number {
  const bonus = process.env.APIFY_MONTHLY_CREDIT_USD;
  if (!bonus) return BASE_CREDIT_USD;
  const until = process.env.APIFY_CREDIT_UNTIL;
  // An undated override would quietly outlive the bonus it describes, so it is
  // only honoured while its end date is still ahead.
  if (until && new Date().toISOString().slice(0, 10) > until) return BASE_CREDIT_USD;
  return Number(bonus) || BASE_CREDIT_USD;
}

const USD_PER_CU = 0.2;
/** Warn well before the credit is gone, so a planned run is not cut in half. */
const WARN_AT = 0.7;

type Run = {
  at: string;
  actor: string;
  results: number;
  computeUnits: number;
  /** What the run actually cost, in USD. The only figure the ledger trusts. */
  costUsd: number;
  note?: string;
};
type Ledger = {
  /** Start date of the billing period, ISO, e.g. "2026-09-11". */
  period: string;
  /** The old calendar-month key. Read for migration, never written. */
  month?: string;
  runs: Run[];
  creditUsd: number;
};

/** The billing period containing `d`: [start, end] as ISO dates, end inclusive. */
function periodOf(d = new Date()): { start: string; end: string } {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  // Before the anchor day we are still inside the period that began last month.
  const startMonth = d.getUTCDate() >= ANCHOR_DAY ? m : m - 1;
  const start = new Date(Date.UTC(y, startMonth, ANCHOR_DAY));
  const end = new Date(Date.UTC(y, startMonth + 1, ANCHOR_DAY));
  end.setUTCDate(end.getUTCDate() - 1);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

function read(): Ledger {
  const { start } = periodOf();
  try {
    const l = JSON.parse(fs.readFileSync(LEDGER, "utf8")) as Ledger;
    if (l.period === start) return l;

    // Either a genuine rollover, or a ledger still keyed by calendar month.
    // Keep whatever runs fall inside the CURRENT period and recompute from
    // them - discarding the lot would throw away real spend, and keeping the
    // lot is the bug this replaced.
    const kept = (l.runs ?? []).filter((r) => (r.at ?? "").slice(0, 10) >= start);
    return {
      period: start,
      runs: kept,
      creditUsd: kept.reduce((n, r) => n + (r.costUsd ?? r.computeUnits * USD_PER_CU), 0),
    };
  } catch {
    /* no ledger yet - start clean */
  }
  return { period: start, runs: [], creditUsd: 0 };
}

function write(l: Ledger) {
  fs.mkdirSync(SOURCES_DIR, { recursive: true });
  fs.writeFileSync(LEDGER, JSON.stringify(l, null, 2), "utf8");
}

function report(l: Ledger) {
  const credit = creditForToday();
  const { start, end } = periodOf();
  const pct = (l.creditUsd / credit) * 100;
  const bar = "#".repeat(Math.min(20, Math.round(pct / 5))).padEnd(20, ".");
  const colour = pct >= 100 ? C.red : pct >= WARN_AT * 100 ? C.yellow : C.green;
  const bonus = credit > BASE_CREDIT_USD ? `, incl. bonus to ${process.env.APIFY_CREDIT_UNTIL}` : "";

  console.log(`${C.bold}Apify credit${C.reset} ${C.dim}(${start} to ${end}${bonus})${C.reset}`);
  console.log(`  ${colour}${bar}${C.reset} $${l.creditUsd.toFixed(2)} of $${credit.toFixed(2)}`);
  console.log(`  runs      ${l.runs.length}`);
  console.log(`  results   ${l.runs.reduce((n, r) => n + r.results, 0)} jobs returned`);
  if (l.runs.length) {
    console.log(`\n  ${C.dim}recent:${C.reset}`);
    for (const r of l.runs.slice(-5)) {
      console.log(
        `    ${C.dim}${r.at.slice(0, 16).replace("T", " ")}${C.reset} ` +
          `${r.actor.slice(0, 38).padEnd(38)} ${String(r.results).padStart(4)} results ` +
          `${C.dim}$${(r.costUsd ?? r.computeUnits * USD_PER_CU).toFixed(2)}${C.reset}`,
      );
    }
  }
  if (pct >= 100) {
    console.log(
      `\n${C.red}This period's credit is spent. It renews on ${periodOf().end} + 1 day.${C.reset}` +
        `\n${C.dim}Check console.apify.com/billing before believing it - this ledger is an estimate.${C.reset}`,
    );
  } else if (pct >= WARN_AT * 100) {
    console.log(`\n${C.yellow}Over ${Math.round(WARN_AT * 100)}% of the credit is gone. Check before running more.${C.reset}`);
  }
}

function main() {
  const ledger = read();

  // Normalise a legacy calendar-month ledger on disk the first time it is seen,
  // so the /settings/sources page - which reads the file, not this script - stops showing
  // two billing periods added together. Migrating is not editing spend by hand:
  // it drops runs belonging to a period that has already closed and recomputes
  // the rest from the runs themselves.
  const stale = fs.existsSync(LEDGER) && !JSON.parse(fs.readFileSync(LEDGER, "utf8")).period;
  if (stale) {
    write(ledger);
    console.log(
      `${C.dim}Ledger migrated to billing periods (${periodOf().start} to ${periodOf().end}).${C.reset}\n`,
    );
  }

  if (has("status") || !val("actor")) {
    report(ledger);
    if (!has("status")) {
      console.log(
        `\n${C.dim}To record a run:  npm run apify:record -- --actor <name> --results <n> --cost <billed USD>${C.reset}`,
      );
    }
    return;
  }

  const computeUnits = num("cu", 0);
  // --cost is the billed figure copied from console.apify.com/billing and always
  // wins. --cu/--fees remain as a fallback for compute-metered actors, but they
  // are an estimate and the ledger says so.
  const explicitCost = val("cost") !== undefined ? num("cost", 0) : null;
  const cost = explicitCost ?? computeUnits * USD_PER_CU + num("fees", 0);

  const run: Run = {
    at: new Date().toISOString(),
    actor: val("actor")!,
    results: num("results", 0),
    // Apify reports compute units on the run itself; pass what it reported.
    computeUnits,
    costUsd: Number(cost.toFixed(4)),
    ...(val("note") ? { note: val("note") } : {}),
  };

  ledger.runs.push(run);
  ledger.creditUsd = Number((ledger.creditUsd + cost).toFixed(4));
  write(ledger);

  console.log(`${C.green}Recorded.${C.reset}`);
  if (explicitCost === null) {
    console.log(
      `${C.yellow}Estimated from --cu/--fees.${C.reset} ${C.dim}Check console.apify.com/billing and ` +
        `re-record with --cost if it differs - the start fee is charged per GB of memory, and result ` +
        `events count every item scraped, not just the unique ones returned.${C.reset}`,
    );
  }
  console.log("");
  report(ledger);
}

main();
