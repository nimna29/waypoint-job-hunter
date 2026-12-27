"use client";

import { useEffect, useRef, useState } from "react";
import { Circle, CircleAlert, CircleCheck, Loader2, Radar } from "lucide-react";
import { Modal } from "@/components/modal";
import { ProgressLink } from "@/components/navigation-progress";
import { Button, Skeleton, buttonClass } from "@/components/ui";
import type { HarvestView } from "@/lib/harvest-schedule";
import { cn, formatDateTime } from "@/lib/utils";

const ICON = {
  done: <CircleCheck size={14} className="text-emerald-300" aria-hidden />,
  failed: <CircleAlert size={14} className="text-amber-300" aria-hidden />,
  running: <Loader2 size={14} className="animate-spin text-accent" aria-hidden />,
  waiting: <Circle size={14} className="text-fg-faint" aria-hidden />,
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * How the search is getting on, board by board, or how the last one went. It follows
 * any search, the daily one included, and closing it leaves the search running.
 */
export function SearchProgress({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [v, setV] = useState<HarvestView | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) return;
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    const load = async () => {
      const next: HarvestView | null = await fetch("/api/harvest/progress", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (closed) return;
      setError(!next);
      if (next) setV(next);
      if (!next || next.running) timer = setTimeout(load, 2_000);
    };
    void load();
    return () => {
      closed = true;
      clearTimeout(timer);
      setV(null);
    };
  }, [open]);

  const done = v?.steps.filter((s) => s.state === "done" || s.state === "failed").length ?? 0;
  const failed = v?.steps.filter((s) => s.state === "failed").length ?? 0;
  const total = v?.steps.length ?? 0;
  const found = v?.steps.reduce((n, s) => n + (s.found ?? 0), 0) ?? 0;

  // A long list scrolls: keep the board being searched in sight as it moves on.
  const current = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // In braces: newer browsers return a promise from this, which React would take for a cleanup.
    current.current?.scrollIntoView({ block: "nearest" });
  }, [done, total]);

  const minutes = v?.startedAt ? Math.floor((Date.now() - Date.parse(v.startedAt)) / 60_000) : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={!v ? "Search status" : v.running ? "Searching the job boards" : "Last search"}
      subtitle="It reads the free job boards one after another. It uses no AI and costs nothing."
      icon={<Radar size={15} className="text-accent" aria-hidden />}
      footer={
        <>
          {v?.running && <p className="mr-auto text-xs text-fg-faint">You can close this. The search carries on.</p>}
          {failed > 0 && (
            <ProgressLink href="/settings/sources" onClick={onClose} className={buttonClass()}>
              Job board settings
            </ProgressLink>
          )}
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <div className="space-y-3 px-5 py-4">
        {error && <p className="text-xs text-amber-300">The app is not answering. Trying again...</p>}
        {v?.problem && <p className="text-xs text-amber-300">The search you started stopped before it finished: {v.problem}</p>}
        {!v ? (
          !error && <Skeleton className="h-40" />
        ) : total === 0 ? (
          <p className="text-sm text-fg-muted">{v.running ? "Starting the search..." : "No search has run yet."}</p>
        ) : (
          <>
            <div
              role="progressbar"
              aria-label="Job boards searched"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={done}
              className="h-1.5 overflow-hidden rounded-full bg-surface-3"
            >
              <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(done / total) * 100}%` }} />
            </div>
            <p className="text-xs text-fg-subtle">
              {v.running
                ? done === total
                  ? "Every search is done. Adding the new adverts to your list..."
                  : `${done} of ${count(total, "search", "searches")} done. Running for ${minutes < 1 ? "less than a minute" : count(minutes, "minute")}${v.lastMinutes ? `; the last one took ${v.lastMinutes}` : ""}.`
                : `Finished ${formatDateTime(v.finishedAt)}, after ${v.lastMinutes ? count(v.lastMinutes, "minute") : "less than a minute"}.`}
              {found > 0 && ` ${count(found, "advert")} found.`}
              {v.fresh > 0 && ` ${v.fresh} not seen before.`}
              {failed > 0 && <span className="text-amber-300"> {failed} did not work.</span>}
            </p>
            <ul className="max-h-[45vh] divide-y divide-line/60 overflow-y-auto rounded-control border border-line" tabIndex={0} aria-label="Searches">
              {v.steps.map((s, i) => (
                <li key={i} ref={s.state === "running" ? current : undefined} className="flex items-start gap-2.5 px-3 py-2 text-xs">
                  <span className="mt-px shrink-0">{ICON[s.state]}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn(s.state === "waiting" ? "text-fg-faint" : "text-fg")}>{s.name}</span>
                    {s.note && <span className="mt-0.5 block text-amber-300">{s.note}</span>}
                  </span>
                  <span className={cn("shrink-0 tabular-nums", s.state === "failed" ? "text-amber-300" : "text-fg-faint")}>
                    {s.state === "done"
                      ? s.found === null ? "Done" : count(s.found, "advert")
                      : { failed: "Did not work", running: "Searching...", waiting: "Waiting" }[s.state]}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}
