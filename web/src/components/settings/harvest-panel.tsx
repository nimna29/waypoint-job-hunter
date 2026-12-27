"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, CircleAlert, CircleCheck, Loader2, Play, Sunrise } from "lucide-react";
import { SearchProgress } from "@/components/search-progress";
import { Button, Panel } from "@/components/ui";
import { nameStep } from "@/lib/harvest-plan";
import type { HarvestStatus } from "@/lib/harvest-schedule";
import { cn, formatDateTime } from "@/lib/utils";

const INPUT =
  "h-8 w-36 rounded-control border border-line bg-surface-2 px-2.5 text-sm text-fg focus:border-accent/60 focus:outline-none";

const stepName = (step: string) => {
  const { source, pass } = nameStep(step);
  return pass ? `${source} (${pass})` : source;
};

/**
 * Settings > Sources: the daily harvest - Run now, the in-app schedule, the
 * Windows task, and what the last run collected (lib/harvest-schedule.ts).
 */
export function HarvestPanel({ initial, ready }: { initial: HarvestStatus; /** Settings > Where you search has something to search for. */ ready: boolean }) {
  const [s, setS] = useState(initial);
  const [inAppAt, setInAppAt] = useState(initial.inApp.at ?? "19:00");
  const [taskAt, setTaskAt] = useState((initial.windowsTask.supported && initial.windowsTask.at) || "19:00");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showing, setShowing] = useState(false);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/harvest", { cache: "no-store" });
    if (r.ok) setS(await r.json());
  }, []);

  // While a harvest runs, follow it.
  useEffect(() => {
    if (!s.running) return;
    const t = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(t);
  }, [s.running, refresh]);

  async function act(label: string, init: RequestInit, ok: string) {
    setBusy(label);
    setMsg(null);
    try {
      const r = await fetch("/api/harvest", { ...init, headers: { "Content-Type": "application/json" } });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "That did not work.");
      if (j.inApp) setS(j);
      else await refresh();
      setMsg({ ok: true, text: ok });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  const put = (b: object, ok: string, label: string) => act(label, { method: "PUT", body: JSON.stringify(b) }, ok);
  const wt = s.windowsTask;
  const both = s.inApp.at && wt.supported && wt.registered;
  const failed = s.last?.results.filter((r) => !r.ok) ?? [];
  const files = s.last?.results.filter((r) => r.file).length ?? 0;

  return (
    <Panel
      title="Daily harvest"
      icon={<Sunrise size={13} className="text-accent" aria-hidden />}
      action={
        <Button
          size="sm"
          variant="primary"
          disabled={!ready || s.running || busy !== null}
          onClick={async () => {
            if (await act("run", { method: "POST" }, "Started. It takes about twenty minutes.")) setShowing(true);
          }}
        >
          {s.running || busy === "run" ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Play size={12} aria-hidden />}
          {s.running ? "Running..." : "Run now"}
        </Button>
      }
    >
      <p className="text-xs leading-relaxed text-fg-subtle">
        Searches the free job boards for what is in{" "}
        <a href="/settings/search" className="text-accent-soft hover:underline">Where you search</a> and lists what it
        finds under <a href="/adverts" className="text-accent-soft hover:underline">Collected adverts</a>. Nothing
        reaches your board until you add it there, or an agent scores and adds it. Paid sources - Brave, Apify - are never
        part of it.
      </p>
      {!ready && (
        <p className="mt-2 text-xs text-amber-300">
          Nothing to search for yet - <a href="/settings/search" className="underline">choose your country and job titles</a> first.
        </p>
      )}

      <div className="mt-3 rounded-control border border-line bg-surface-2/60 px-3 py-2 text-xs">
        {s.last ? (
          <p className="text-fg-muted">
            Last run {formatDateTime(s.last.finishedAt)}, {s.last.minutes} min - {s.last.results.length - failed.length} of{" "}
            {s.last.results.length} steps ok, {files} file{files === 1 ? "" : "s"} written.
            {failed.length > 0 && (
              <span className="text-amber-300"> Failed: {failed.map((f) => stepName(f.step)).join(", ")}.</span>
            )}
          </p>
        ) : (
          <p className="text-fg-subtle">No harvest has run on this computer yet.</p>
        )}
        {(s.running || s.last) && (
          <button type="button" onClick={() => setShowing(true)} className="mt-1 text-accent-soft hover:underline">
            {s.running ? "View progress" : "Details of each job board"}
          </button>
        )}
        <SearchProgress open={showing} onClose={() => setShowing(false)} />
        {s.lastAppRun && !s.lastAppRun.ok && (
          <p className="mt-1 whitespace-pre-wrap text-amber-300">
            The run started at {formatDateTime(s.lastAppRun.at)} did not finish cleanly: {s.lastAppRun.tail}
          </p>
        )}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
            <CalendarClock size={12} aria-hidden /> In the app
          </h3>
          <p className="mt-1 text-2xs leading-relaxed text-fg-subtle">
            Runs at this time while the app is open; if it was closed then, it runs when you next open it.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input type="time" value={inAppAt} onChange={(e) => setInAppAt(e.target.value)} className={INPUT} aria-label="Time" />
            <Button size="sm" disabled={busy !== null} onClick={() => put({ inApp: inAppAt }, `Daily at ${inAppAt} while the app is open.`, "inApp")}>
              {busy === "inApp" && <Loader2 size={12} className="animate-spin" aria-hidden />} {s.inApp.at ? "Change" : "Turn on"}
            </Button>
            {s.inApp.at && (
              <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => put({ inApp: null }, "The app will not start a harvest by itself.", "inAppOff")}>
                Turn off
              </Button>
            )}
          </div>
          <p className="mt-1.5 text-2xs text-fg-faint">
            {s.inApp.at ? `On - daily at ${s.inApp.at}. Next: ${s.inApp.next ? formatDateTime(s.inApp.next) : "-"}.` : "Off."}
          </p>
        </div>

        <div>
          <h3 className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
            <CalendarClock size={12} aria-hidden /> Windows Task Scheduler
          </h3>
          {!wt.supported ? (
            <p className="mt-1 text-2xs leading-relaxed text-fg-subtle">{wt.why}</p>
          ) : (
            <>
              <p className="mt-1 text-2xs leading-relaxed text-fg-subtle">
                Runs even when the app is closed, while you are signed in to Windows; if the PC was off, it runs when
                you next sign in.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input type="time" value={taskAt} onChange={(e) => setTaskAt(e.target.value)} className={INPUT} aria-label="Time" />
                <Button
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => put({ windowsTask: taskAt }, `Windows will run it daily at ${taskAt}, from this copy of the app.`, "task")}
                >
                  {busy === "task" && <Loader2 size={12} className="animate-spin" aria-hidden />}{" "}
                  {wt.registered ? (wt.elsewhere ? "Move it here" : "Change") : "Schedule it"}
                </Button>
                {wt.registered && (
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => put({ windowsTask: null }, "Removed from Task Scheduler.", "taskOff")}>
                    Remove
                  </Button>
                )}
              </div>
              <p className={cn("mt-1.5 text-2xs", wt.registered && wt.elsewhere ? "text-amber-300" : "text-fg-faint")}>
                {wt.registered
                  ? `Scheduled daily at ${wt.at ?? "?"} (${wt.state}). Next: ${wt.nextRun ? formatDateTime(wt.nextRun) : "-"}. Last: ${
                      wt.lastRun ? `${formatDateTime(wt.lastRun)}, ${wt.lastResult === 0 ? "ok" : `result ${wt.lastResult}`}` : "never"
                    }.` + (wt.elsewhere ? ` It runs from another folder (${wt.folder}) - press Move it here.` : "")
                  : "Not scheduled."}
              </p>
            </>
          )}
        </div>
      </div>

      {both && (
        <p className="mt-3 flex items-start gap-1.5 text-2xs text-amber-300">
          <CircleAlert size={12} className="mt-px shrink-0" aria-hidden /> Both schedules are on, so it may run twice a day.
          One is enough - turn the other off.
        </p>
      )}
      {msg && (
        <p className={cn("mt-3 flex items-start gap-1.5 text-xs", msg.ok ? "text-emerald-300" : "text-red-300")}>
          {msg.ok ? <CircleCheck size={13} className="mt-px shrink-0" aria-hidden /> : <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />}
          <span className="whitespace-pre-wrap">{msg.text}</span>
        </p>
      )}
    </Panel>
  );
}
