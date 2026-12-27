"use client";

import { useState } from "react";
import { Check, ChevronRight, ExternalLink, Eye, EyeOff, Loader2, Plus } from "lucide-react";
import { ProgressLink } from "@/components/navigation-progress";
import { Button, Chip, Skeleton, WorkModeChip, buttonClass } from "@/components/ui";
import type { AdvertItem } from "@/lib/adverts";
import { daysLeft } from "@/lib/dates";
import { cn, formatDay, relativeDays } from "@/lib/utils";

type Done = { kind: "added"; id: string; note: string | null; abroad: boolean } | { kind: "hidden" } | { kind: "shown" };
type Full = { text: string; complete: boolean };

/**
 * The adverts, one row each. A row that was added or hidden stays where it is and says
 * so until the list is next loaded: rows that vanish under the pointer make the next
 * press land on the wrong one.
 */
export function AdvertList({ items, side, hidden }: { items: AdvertItem[]; side: "IT" | "OTHER"; hidden: boolean }) {
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface">
      {items.map((a) => (
        <AdvertRow key={a.key} a={a} side={side} hidden={hidden} />
      ))}
    </ul>
  );
}

function AdvertRow({ a, side, hidden }: { a: AdvertItem; side: "IT" | "OTHER"; hidden: boolean }) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState<Full | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);
  const left = daysLeft(a.closing);

  async function toggle() {
    setOpen(!open);
    if (open || full) return;
    const r = await fetch(`/api/adverts?key=${encodeURIComponent(a.key)}`).catch(() => null);
    const j = await r?.json().catch(() => null);
    setFull(r?.ok && j ? { text: j.text, complete: j.complete } : { text: a.opening, complete: false });
  }

  async function act(action: "add" | "hide" | "show") {
    setBusy(action);
    setError(null);
    try {
      const r = await fetch("/api/adverts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: a.key, action, side }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "That did not work.");
      setDone(
        action === "add" ? { kind: "added", id: j.id, note: j.note, abroad: j.track === "ABROAD" }
        : action === "hide" ? { kind: "hidden" }
        : { kind: "shown" },
      );
      if (action === "hide") setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  // Hidden on this list, or brought back on the hidden one: the opposite press undoes it.
  const away = done?.kind === (hidden ? "shown" : "hidden");
  const spin = <Loader2 size={13} className="animate-spin" aria-hidden />;

  return (
    <li className={cn("px-4 py-3 transition-opacity", away && "opacity-55")}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-[400px]">
          <button
            type="button"
            onClick={() => void toggle()}
            aria-expanded={open}
            className="flex max-w-full items-start gap-1.5 text-left text-base font-medium text-fg transition hover:text-accent-soft"
          >
            <ChevronRight size={15} aria-hidden className={cn("mt-[3px] shrink-0 text-fg-faint transition-transform", open && "rotate-90")} />
            <span className="min-w-0 break-words">{a.title}</span>
          </button>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 pl-[21px] text-xs text-fg-subtle">
            <span className="text-fg-muted">{a.company}</span>
            {a.location && <span>{a.location}</span>}
            {a.mode !== "UNKNOWN" && <WorkModeChip mode={a.mode} />}
            {a.salary && <span className="text-fg-muted">{a.salary}</span>}
          </div>
          {!open && a.opening && <p className="mt-1 line-clamp-2 pl-[21px] text-xs leading-relaxed text-fg-faint">{a.opening}</p>}
        </div>

        <div className="ml-auto flex shrink-0 flex-col items-end gap-1.5">
          <div className="flex items-center gap-1.5">
            {done?.kind === "added" ? (
              <ProgressLink href={`/jobs/${done.id}`} className={buttonClass("secondary", "md", "text-emerald-300")}>
                <Check size={13} aria-hidden /> Added - view on {done.abroad ? "Jobs Abroad" : "your board"}
              </ProgressLink>
            ) : (
              <>
                {!away && (
                  <Button onClick={() => void act("add")} disabled={busy !== null}>
                    {busy === "add" ? spin : <Plus size={13} aria-hidden />} {busy === "add" ? "Adding..." : "Add to board"}
                  </Button>
                )}
                {hidden !== away ? (
                  <Button variant="ghost" onClick={() => void act("show")} disabled={busy !== null}>
                    {busy === "show" ? spin : <Eye size={13} aria-hidden />} {away ? "Undo" : "Bring back"}
                  </Button>
                ) : (
                  <Button variant="ghost" onClick={() => void act("hide")} disabled={busy !== null}>
                    {busy === "hide" ? spin : <EyeOff size={13} aria-hidden />} {away ? "Undo" : "Hide"}
                  </Button>
                )}
              </>
            )}
            <a href={a.link} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost")} title="Open the advert on its own site">
              <ExternalLink size={13} aria-hidden /> Open
            </a>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-2xs text-fg-faint">
            {left !== null && left <= 7 && (
              <Chip className="bg-amber-500/10 text-amber-300 ring-amber-500/25">
                {left <= 0 ? "closes today" : left === 1 ? "closes tomorrow" : `closes in ${left} days`}
              </Chip>
            )}
            {left !== null && left > 7 && <span>closes {formatDay(a.closing, { day: "numeric", month: "short" })}</span>}
            {a.posted && <span>posted {relativeDays(a.posted)}</span>}
            <span title={a.alsoOn.length ? `Also on ${a.alsoOn.join(", ")}` : undefined}>
              {a.source}
              {a.alsoOn.length > 0 && ` +${a.alsoOn.length}`}
            </span>
          </div>
        </div>
      </div>

      {done?.kind === "added" && done.note && <p className="mt-1.5 pl-[21px] text-xs text-amber-300">{done.note}</p>}
      {error && <p role="alert" className="mt-1.5 pl-[21px] text-xs text-red-300">{error}</p>}

      {open && (
        <div className="mt-2 pl-[21px]">
          {full ? (
            <>
              <div className="max-h-[420px] max-w-[85ch] overflow-y-auto whitespace-pre-line rounded-control bg-surface-2/60 px-3.5 py-3 text-sm leading-relaxed text-fg-muted">
                {full.text || "The job board gave no text for this one."}
              </div>
              {!full.complete && (
                <p className="mt-1.5 text-xs text-fg-faint">This is only the opening. Press Open to read the rest on the job board.</p>
              )}
            </>
          ) : (
            <div className="space-y-2 py-1" role="status" aria-label="Reading the advert">
              <Skeleton className="h-3 w-3/5" />
              <Skeleton className="h-3 w-4/5" />
              <Skeleton className="h-3 w-2/5" />
            </div>
          )}
        </div>
      )}
    </li>
  );
}
