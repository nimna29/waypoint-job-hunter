"use client";

import { useEffect, useState } from "react";
import { ProgressLink } from "./navigation-progress";
import { APPLIED_PERIODS, isAppliedPeriod, type AppliedPeriod } from "@/lib/applied-period";
import { cn } from "@/lib/utils";

const STORE_KEY = "job-hunter:applied-period";

export type AppliedPeriodCount = {
  days: AppliedPeriod;
  count: number;
  /** "since midnight", "since Sat 26 Sep" - formatted on the server. */
  hint: string;
  /** The board filtered to exactly the jobs this count covers. */
  href: string;
};

/**
 * A stat tile with a period switch on it.
 *
 * Built alongside `Stat` rather than inside it, because the switch buttons
 * cannot live inside the tile's link - a button nested in an anchor is invalid
 * HTML and the click would navigate as well as switch. So the number is the
 * link, and the switch sits on the line below it.
 *
 * All three counts arrive with the page, so switching is instant and never
 * touches the server. The chosen period is remembered per browser.
 */
export function AppliedPeriodStat({
  periods,
  active,
}: {
  periods: AppliedPeriodCount[];
  /** The period whose filter is on the board right now, if any. */
  active?: AppliedPeriod;
}) {
  const [days, setDays] = useState<AppliedPeriod>(active ?? 1);

  /* Read after mount, so the server render and the first client render agree. */
  useEffect(() => {
    if (active) return;
    try {
      const stored = window.localStorage.getItem(STORE_KEY);
      if (isAppliedPeriod(stored)) setDays(Number(stored) as AppliedPeriod);
    } catch {
      /* private window or blocked storage - the default is fine */
    }
  }, [active]);

  const choose = (d: AppliedPeriod) => {
    setDays(d);
    try {
      window.localStorage.setItem(STORE_KEY, String(d));
    } catch {
      /* not worth surfacing */
    }
  };

  const current = periods.find((p) => p.days === days) ?? periods[0];
  const on = active === current.days;

  /* The same three rows as every other tile - label, number, hint line - so it
     lines up with its neighbours. The switch takes the hint line, and the
     "since Sat 26 Sep" detail moves into the number's tooltip, because a
     segmented control beside the label wrapped it and overflowed the tile. */
  return (
    <div
      className={cn(
        "rounded-control border bg-surface px-3.5 py-2.5 transition",
        on ? "border-accent/60 ring-1 ring-inset ring-accent/30" : "border-line",
      )}
    >
      <div className="truncate text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle">
        Applied in
      </div>
      <ProgressLink
        href={current.href}
        title={`${current.count} applied ${current.hint} - show them`}
        aria-current={on ? "page" : undefined}
        className={cn(
          "mt-0.5 block text-xl font-semibold tabular-nums text-fg hover:underline hover:decoration-1 hover:underline-offset-4",
          current.count > 0 && "text-amber-300",
        )}
      >
        {current.count}
      </ProgressLink>
      <div role="group" aria-label="Period" className="flex gap-2 text-2xs">
        {APPLIED_PERIODS.map((p) => (
          <button
            key={p.days}
            type="button"
            onClick={() => choose(p.days)}
            aria-pressed={p.days === days}
            title={p.label}
            className={cn(
              "tabular-nums transition",
              p.days === days
                ? "font-medium text-fg underline decoration-accent decoration-1 underline-offset-2"
                : "text-fg-faint hover:text-fg-subtle",
            )}
          >
            {p.short}
          </button>
        ))}
      </div>
    </div>
  );
}
