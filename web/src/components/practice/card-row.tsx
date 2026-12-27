"use client";

import { useState } from "react";
import { ChevronRight, Star, Volume2 } from "lucide-react";
import { Chip } from "@/components/ui";
import { cn } from "@/lib/utils";
import { KIND_META } from "@/lib/practice/meta";
import { STAGE_META, stageOf } from "@/lib/practice/srs";
import type { PracticeCardKind } from "@prisma/client";

export type BrowseCard = {
  id: string;
  kind: PracticeCardKind;
  prompt: string;
  context: string | null;
  answer: string;
  variants: string[];
  keyPoints: string[];
  pitfalls: string[];
  notes: string | null;
  progress: { reps: number; intervalDays: number; starred: boolean; streak: number } | null;
};

function speak(text: string) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-GB";
  u.rate = 0.92;
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith("en-GB"));
  if (voice) u.voice = voice;
  window.speechSynthesis.speak(u);
}

/**
 * One card, read rather than drilled.
 *
 * The deck page is for reading through the material - before an interview, or
 * on a phone on the bus. Starring is here rather than in the runner because
 * that is where they will be when they notice a card matters: reading the list,
 * not mid-rehearsal.
 */
export function CardRow({ card }: { card: BrowseCard }) {
  const [open, setOpen] = useState(false);
  const [starred, setStarred] = useState(card.progress?.starred ?? false);
  const stage = stageOf(card.progress);
  const kind = KIND_META[card.kind];

  async function toggleStar() {
    const next = !starred;
    setStarred(next);
    const res = await fetch(`/api/practice/cards/${card.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starred: next }),
    });
    if (!res.ok) setStarred(!next);
  }

  return (
    <li className="border-b border-line last:border-0">
      <div className="flex items-start gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
        >
          <ChevronRight
            size={14}
            className={cn("mt-1 shrink-0 text-fg-faint transition", open && "rotate-90")}
          />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span
                className={cn("h-1.5 w-1.5 shrink-0 rounded-full", STAGE_META[stage].dot)}
                title={STAGE_META[stage].label}
              />
              <span className="text-sm font-medium text-fg">{card.prompt}</span>
            </span>
            {card.context && !open && (
              <span className="mt-0.5 block truncate text-xs text-fg-faint">{card.context}</span>
            )}
          </span>
        </button>
        <Chip className={cn(kind.chip, "mt-0.5 shrink-0")}>{kind.label}</Chip>
        <button
          type="button"
          onClick={toggleStar}
          title={starred ? "Remove from starred" : "Star this one for extra practice"}
          aria-label={starred ? "Remove from starred" : "Star this card"}
          className="mt-0.5 shrink-0 rounded p-1 text-fg-faint transition hover:bg-white/5 hover:text-fg"
        >
          <Star size={14} className={cn(starred && "fill-amber-300 text-amber-300")} />
        </button>
      </div>

      {open && (
        <div className="space-y-3 px-4 pb-4 pl-11">
          {card.context && <p className="text-xs text-fg-subtle">{card.context}</p>}

          <div className="rounded-control border border-line bg-surface-2 p-3">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                The answer
              </span>
              <button
                type="button"
                onClick={() => speak(card.answer)}
                title="Listen"
                className="rounded p-1 text-fg-faint hover:bg-white/5 hover:text-fg"
              >
                <Volume2 size={13} />
              </button>
            </div>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg">{card.answer}</p>
          </div>

          {card.variants.length > 0 && (
            <ul className="space-y-1.5">
              {card.variants.map((v) => (
                <li
                  key={v}
                  className="flex items-start gap-2 rounded-control border border-line px-3 py-2 text-sm leading-relaxed text-fg-muted"
                >
                  <span className="flex-1">{v}</span>
                  <button
                    type="button"
                    onClick={() => speak(v)}
                    title="Listen"
                    className="shrink-0 rounded p-1 text-fg-faint hover:bg-white/5 hover:text-fg"
                  >
                    <Volume2 size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {card.keyPoints.length > 0 && (
            <div>
              <p className="mb-1 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                The beats
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {card.keyPoints.map((p) => (
                  <li
                    key={p}
                    className="rounded-chip bg-white/5 px-1.5 py-0.5 text-2xs text-fg-muted"
                  >
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {card.pitfalls.length > 0 && (
            <div>
              <p className="mb-1 text-2xs font-semibold uppercase tracking-[0.06em] text-rose-300/80">
                What sinks it
              </p>
              <ul className="space-y-1">
                {card.pitfalls.map((p) => (
                  <li key={p} className="flex items-start gap-2 text-sm text-fg-muted">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-rose-400/60" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {card.notes && (
            <p className="border-l-2 border-line-2 pl-3 text-sm leading-relaxed text-fg-subtle">
              {card.notes}
            </p>
          )}

          {card.progress && card.progress.reps > 0 && (
            <p className="text-2xs text-fg-faint">
              Rehearsed {card.progress.reps} time{card.progress.reps === 1 ? "" : "s"}
              {card.progress.streak > 0 && `, ${card.progress.streak} clean in a row`}
              {card.progress.intervalDays >= 1 &&
                `, next in about ${Math.round(card.progress.intervalDays)} day${Math.round(card.progress.intervalDays) === 1 ? "" : "s"}`}
              .
            </p>
          )}
        </div>
      )}
    </li>
  );
}
