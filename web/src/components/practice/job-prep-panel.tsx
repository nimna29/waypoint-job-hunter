"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Pin, Play } from "lucide-react";
import { ProgressLink } from "@/components/navigation-progress";
import { DeckPinButton, UnlinkDeckButton } from "@/components/practice/deck-actions";
import { SearchPopover } from "@/components/practice/search-popover";
import { buttonClass } from "@/components/ui";
import { cn } from "@/lib/utils";

export type PrepDeck = {
  id: string;
  slug: string;
  title: string;
  count: number;
  track: "interview" | "general";
  pinned: boolean;
  /** Linked by hand (can be unlinked), rather than written for this job. */
  linked: boolean;
};

type DeckHit = {
  id: string;
  title: string;
  track: "INTERVIEW" | "GENERAL";
  count: number;
  pinned: boolean;
  onJob: boolean;
};

/**
 * The Interview prep panel on a job page: the decks for this job, whole.
 *
 * Their words, 2026-11-10: "when linking to the job post, not individual cards,
 * the main one need to be link". So the panel lists decks - the ones written
 * for this job and the ones linked here by hand (a standing deck such as
 * "Phone screens") - each with its pin. "Link a deck" puts any deck on this
 * page; "Drill all" runs every card in them in one session.
 */
export function JobPrepPanel({
  jobId,
  decks,
  total,
}: {
  jobId: string;
  decks: PrepDeck[];
  /** Every live card in those decks - what "Drill all" will run. */
  total: number;
}) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);

  async function link(hit: DeckHit) {
    setPicking(false);
    setBusy(true);
    const res = await fetch(`/api/practice/decks/${hit.id}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId }),
    });
    setBusy(false);
    if (res.ok) router.refresh();
  }

  return (
    <div className="space-y-3">
      {decks.length === 0 ? (
        <p className="text-xs text-fg-subtle">
          Nothing yet. Link a deck below - a standing one such as Phone screens - or ask Claude
          Code for the questions this employer is likely to ask, and they land here as a deck to
          rehearse out loud.
        </p>
      ) : (
        <ul className="space-y-2">
          {decks.map((deck) => (
            <li
              key={deck.id}
              className={cn(
                "flex items-center gap-1 rounded-control border border-line pr-1 transition hover:border-line-2",
                deck.pinned && "border-amber-300/30",
              )}
            >
              <ProgressLink
                href={`/practice/${deck.track}/${deck.slug}`}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-2 text-sm text-fg-muted transition hover:text-fg"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {deck.linked && <Link2 size={11} className="shrink-0 text-fg-faint" aria-label="Linked" />}
                  <span className="truncate">{deck.title}</span>
                </span>
                <span className="shrink-0 text-2xs tabular-nums text-fg-faint">
                  {deck.count} card{deck.count === 1 ? "" : "s"}
                </span>
              </ProgressLink>
              <DeckPinButton deckId={deck.id} pinned={deck.pinned} />
              {deck.linked && <UnlinkDeckButton deckId={deck.id} jobId={jobId} />}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          ref={anchor}
          type="button"
          disabled={busy}
          onClick={() => setPicking((p) => !p)}
          className={cn(buttonClass("secondary", "sm"), "gap-1.5")}
          title="Put a whole deck on this job's page"
        >
          <Link2 size={12} aria-hidden /> Link a deck
        </button>
        {total > 0 && (
          <ProgressLink
            href={`/practice/interview/session?scope=all&job=${jobId}`}
            className={cn(buttonClass("primary", "sm"), "gap-1.5")}
            title="Every card in these decks, in one session"
          >
            <Play size={12} aria-hidden /> Drill all {total}
          </ProgressLink>
        )}
      </div>

      <SearchPopover<DeckHit>
        anchorRef={anchor}
        open={picking}
        onClose={() => setPicking(false)}
        align="left"
        url={(q) => `/api/practice/decks?jobId=${jobId}&q=${encodeURIComponent(q)}`}
        pick={(j) => (j as { decks?: DeckHit[] }).decks ?? []}
        onPick={link}
        disabled={(h) => h.onJob}
        placeholder="Search the decks - Phone screens, The awkward ones..."
        empty="No deck matches that."
        render={(h) => (
          <span className="flex min-w-0 flex-1 items-start gap-1.5">
            {h.pinned && <Pin size={10} className="mt-1 shrink-0 text-amber-300" aria-hidden />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs text-fg">{h.title}</span>
              <span className="block truncate text-2xs text-fg-subtle">
                {h.count} card{h.count === 1 ? "" : "s"}
                {h.track === "GENERAL" ? " · English" : ""}
                {h.onJob ? " · already on this job" : ""}
              </span>
            </span>
          </span>
        )}
      />
    </div>
  );
}
