"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Radar } from "lucide-react";
import { ProgressLink } from "@/components/navigation-progress";
import { SearchProgress } from "@/components/search-progress";
import { Button, buttonClass } from "@/components/ui";
import { formatDateTime } from "@/lib/utils";

/**
 * Search now, when the last search ran, and keeping the list up to date: files a
 * search has written are read in without anybody asking (lib/advert-sync.ts), so
 * adverts appear while a search is still going through the boards.
 */
export function AdvertSearch({
  running, unread, last, failed, ready,
}: {
  running: boolean;
  unread: number;
  last: string | null;
  /** Searches of the last run that did not work - most often a job board still waiting for its free key. */
  failed: number;
  ready: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState({ running, unread });
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showing, setShowing] = useState(false);
  /** Set once reading failed, so a broken database is not asked again every few seconds. */
  const gaveUp = useRef(false);

  useEffect(() => setState({ running, unread }), [running, unread]);

  const read = useCallback(async () => {
    setReading(true);
    try {
      const r = await fetch("/api/adverts/sync", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "The new adverts could not be read.");
      setState((s) => ({ ...s, unread: 0 }));
      router.refresh();
    } catch (e) {
      gaveUp.current = true;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
    }
  }, [router]);

  useEffect(() => {
    if (state.unread > 0 && !reading && !gaveUp.current) void read();
  }, [state.unread, reading, read]);

  useEffect(() => {
    if (!state.running) return;
    const t = setInterval(async () => {
      const r = await fetch("/api/adverts/sync", { cache: "no-store" }).catch(() => null);
      if (!r?.ok) return;
      const next = await r.json();
      setState(next);
      // Finished: the last search's time and the list are both new.
      if (!next.running) router.refresh();
    }, 8_000);
    return () => clearInterval(t);
  }, [state.running, router]);

  async function start() {
    setError(null);
    const r = await fetch("/api/harvest", { method: "POST" });
    if (r.ok) {
      setState((s) => ({ ...s, running: true }));
      return setShowing(true);
    }
    const j = await r.json().catch(() => ({}));
    setError(j.error ?? "The search did not start.");
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="status" className="text-xs text-fg-faint">
        {error ? (
          <span className="text-amber-300">{error}</span>
        ) : state.running ? (
          "Searching the job boards. New adverts appear here as each one finishes."
        ) : reading ? (
          "Reading in the new adverts..."
        ) : last ? (
          <>
            Last search: {formatDateTime(last)}
            {failed > 0 && <span className="text-amber-300"> - {failed} {failed === 1 ? "part" : "parts"} of it did not work</span>}
          </>
        ) : (
          "No search has run yet."
        )}
      </p>
      {(state.running || last) && (
        <Button variant="ghost" onClick={() => setShowing(true)}>
          {state.running ? "View progress" : "Details"}
        </Button>
      )}
      <SearchProgress open={showing} onClose={() => setShowing(false)} />
      {ready ? (
        <Button variant="primary" disabled={state.running} onClick={() => void start()}>
          {state.running ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Radar size={13} aria-hidden />}
          {state.running ? "Searching..." : "Search now"}
        </Button>
      ) : (
        <ProgressLink href="/settings/search" className={buttonClass("primary")}>
          Choose what to search for
        </ProgressLink>
      )}
    </div>
  );
}
