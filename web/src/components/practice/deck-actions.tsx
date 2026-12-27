"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Briefcase, Link2, Pin, X } from "lucide-react";
import { ProgressLink } from "@/components/navigation-progress";
import { SearchPopover } from "@/components/practice/search-popover";
import { buttonClass } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * Pin a whole deck to the top of its tab - the deck for the interview coming
 * up. Their words, 2026-11-10: "not individual cards with answers and questions,
 * the main Card ... So when I have a interview I can pin that important cards
 * as top". Individual cards keep their star, as before.
 */
export function DeckPinButton({
  deckId,
  pinned: initial,
  withLabel = false,
  className,
}: {
  deckId: string;
  pinned: boolean;
  withLabel?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [pinned, setPinned] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const next = !pinned;
    setPinned(next);
    setBusy(true);
    const res = await fetch(`/api/practice/decks/${deckId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned: next }),
    });
    setBusy(false);
    if (!res.ok) return setPinned(!next);
    router.refresh(); // the tab re-sorts: pinned decks go to the top
  }

  const label = pinned ? "Unpin" : "Pin to top";
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={pinned}
      aria-label={pinned ? "Unpin this deck" : "Pin this deck to the top"}
      title={pinned ? "Unpin" : "Pin to the top of the tab - for the interview coming up"}
      className={cn(
        withLabel
          ? cn(buttonClass("secondary", "lg"), "gap-1.5")
          : "grid h-7 w-7 place-items-center rounded-control text-fg-faint transition hover:bg-white/5 hover:text-amber-300",
        pinned && !withLabel && "text-amber-300",
        className,
      )}
    >
      <Pin size={14} className={cn(pinned && "fill-amber-300 text-amber-300")} />
      {withLabel && label}
    </button>
  );
}

type JobHit = { id: string; title: string; company: string | null; status: string };

/**
 * The jobs a deck is linked to, as chips with an unlink X, and "Link to a job".
 * The deck's own job (the one it was written for) shows as a plain chip - that
 * one is not a link and cannot be removed.
 */
export function DeckJobLinks({
  deckId,
  ownJob,
  linked,
}: {
  deckId: string;
  ownJob: { id: string; label: string } | null;
  linked: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const onDeck = new Set([...(ownJob ? [ownJob.id] : []), ...linked.map((j) => j.id)]);

  async function call(method: "POST" | "DELETE", jobId: string) {
    setBusy(true);
    const res = await fetch(`/api/practice/decks/${deckId}/jobs`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId }),
    });
    setBusy(false);
    if (res.ok) router.refresh();
  }

  const chip =
    "inline-flex max-w-[280px] items-center gap-1 rounded-chip bg-white/5 px-2 py-0.5 text-2xs text-fg-muted ring-1 ring-inset ring-line";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {ownJob && (
        <ProgressLink href={`/jobs/${ownJob.id}`} className={cn(chip, "hover:text-fg")} title="Written for this job">
          <Briefcase size={10} aria-hidden /> <span className="truncate">{ownJob.label}</span>
        </ProgressLink>
      )}
      {linked.map((j) => (
        <span key={j.id} className={chip}>
          <ProgressLink href={`/jobs/${j.id}`} className="inline-flex min-w-0 items-center gap-1 hover:text-fg">
            <Link2 size={10} aria-hidden /> <span className="truncate">{j.label}</span>
          </ProgressLink>
          <button
            type="button"
            disabled={busy}
            onClick={() => call("DELETE", j.id)}
            className="ml-0.5 text-fg-faint hover:text-rose-300"
            aria-label={`Unlink from ${j.label}`}
            title="Unlink from this job"
          >
            <X size={10} />
          </button>
        </span>
      ))}
      <button
        ref={anchor}
        type="button"
        disabled={busy}
        onClick={() => setPicking((p) => !p)}
        className={cn(buttonClass("secondary", "sm"), "gap-1.5")}
        title="Show this deck on a job's page"
      >
        <Link2 size={12} aria-hidden /> Link to a job
      </button>
      <SearchPopover<JobHit>
        anchorRef={anchor}
        open={picking}
        onClose={() => setPicking(false)}
        url={(q) => `/api/jobs?q=${encodeURIComponent(q)}`}
        pick={(j) => (j as { jobs?: JobHit[] }).jobs ?? []}
        onPick={(hit) => {
          setPicking(false);
          void call("POST", hit.id);
        }}
        disabled={(h) => onDeck.has(h.id)}
        placeholder="Search the board - a job title or a company..."
        empty="No job matches that."
        render={(h) => (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs text-fg">{h.title}</span>
            <span className="block truncate text-2xs text-fg-subtle">
              {h.company ?? "No company"}
              {onDeck.has(h.id) ? " · already linked" : ""}
            </span>
          </span>
        )}
      />
    </div>
  );
}

/** Unlink one deck from one job - the X on a linked deck in the job page panel. */
export function UnlinkDeckButton({ deckId, jobId }: { deckId: string; jobId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const res = await fetch(`/api/practice/decks/${deckId}/jobs`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId }),
        });
        setBusy(false);
        if (res.ok) router.refresh();
      }}
      className="grid h-7 w-7 place-items-center rounded-control text-fg-faint transition hover:bg-white/5 hover:text-rose-300"
      aria-label="Unlink this deck from the job"
      title="Unlink from this job - the deck itself stays"
    >
      <X size={13} />
    </button>
  );
}
