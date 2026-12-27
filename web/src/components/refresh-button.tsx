"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCw, Check } from "lucide-react";
import { useNavigation } from "./navigation-progress";
import { cn } from "@/lib/utils";

/**
 * Re-read the page from the database.
 *
 * The backend of this app is a Claude Code session in another window: it
 * imports jobs, writes cover letters, attaches built CVs and appends notes
 * while the page is sitting open, and none of that reaches the browser on its
 * own. The only way to see any of it was a full browser reload, which throws
 * away the scroll position and - before the filters were remembered - the whole
 * filter set with it.
 *
 * `router.refresh()` re-runs the server components and drops the new data into
 * the page that is already there: same scroll, same filters, same open panels,
 * same text selected in the notes editor.
 */
export function RefreshButton({ className }: { className?: string }) {
  const router = useRouter();
  const { run, pending, source } = useNavigation();

  /* Only spins for ITS OWN refresh. `pending` is shared with filter changes and
     row clicks, and an icon that spun every time a filter moved would stop
     meaning anything. */
  const busy = pending && source === "refresh";

  /*
   * A tick for a second and a half afterwards.
   * Most refreshes change nothing visible - that is the normal case, and
   * without this the button reads as broken every time nothing new had arrived.
   */
  const [justDone, setJustDone] = useState(false);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busy) {
      wasBusy.current = true;
      return;
    }
    if (!wasBusy.current) return;
    wasBusy.current = false;
    setJustDone(true);
    const t = setTimeout(() => setJustDone(false), 1500);
    return () => clearTimeout(t);
  }, [busy]);

  return (
    <button
      type="button"
      onClick={() => run("refresh", () => router.refresh())}
      disabled={busy}
      title="Re-read this page from the database - keeps your filters and scroll position"
      aria-label="Refresh the page data"
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control border px-3 text-xs font-medium transition disabled:cursor-not-allowed",
        justDone
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
          : "border-line bg-surface-2 text-fg-subtle hover:border-line-2 hover:text-fg",
        className,
      )}
    >
      {justDone ? (
        <Check size={13} aria-hidden />
      ) : (
        <RotateCw size={13} aria-hidden className={cn(busy && "animate-spin")} />
      )}
      <span className="hidden sm:inline">
        {busy ? "Refreshing…" : justDone ? "Up to date" : "Refresh"}
      </span>
      {/* Announced once, rather than on every frame of the spinner. */}
      <span className="sr-only" role="status">
        {busy ? "Refreshing" : justDone ? "Page data refreshed" : ""}
      </span>
    </button>
  );
}
