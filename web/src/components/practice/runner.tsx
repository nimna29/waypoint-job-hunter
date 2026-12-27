"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Ear,
  Lightbulb,
  Mic,
  MicOff,
  Pencil,
  RotateCcw,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { Button, Card, Chip } from "@/components/ui";
import { ProgressLink } from "@/components/navigation-progress";
import { cn } from "@/lib/utils";
import { checkAnswer, verdictOf } from "@/lib/practice/coverage";
import { previewInterval, type SrsState } from "@/lib/practice/srs";
import { KIND_META, RATINGS } from "@/lib/practice/meta";
import type { PracticeCardKind, PracticeRating } from "@prisma/client";

export type RunnerCard = {
  id: string;
  kind: PracticeCardKind;
  prompt: string;
  context: string | null;
  answer: string;
  variants: string[];
  keyPoints: string[];
  pitfalls: string[];
  notes: string | null;
  seconds: number | null;
  deckTitle: string;
  progress: SrsState | null;
};

const NEW: SrsState = { reps: 0, lapses: 0, ease: 2.5, intervalDays: 0, streak: 0 };

/* -------------------------------------------------------------- the voices */

/**
 * Both halves of this are browser built-ins, so there is no dependency and no
 * cost: speechSynthesis reads the model answer in a British voice for shadowing,
 * and SpeechRecognition transcribes what they say so the key points can actually
 * be checked. Recognition is a Chrome and Edge feature; everywhere else the
 * runner falls back to typing, which drills recall just as well.
 */
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function useSpeech() {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<Recognition | null>(null);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    setSupported(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition));
  }, []);

  const stop = useCallback(() => {
    ref.current?.stop();
    setListening(false);
  }, []);

  const start = useCallback(() => {
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "en-GB";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let final = "";
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0].transcript;
        if (r.isFinal) final += `${text} `;
        else partial += text;
      }
      if (final) setHeard((prev) => `${prev}${final}`);
      setInterim(partial);
    };
    rec.onerror = (e) => {
      /* "aborted" is what a deliberate stop() looks like; it is not a failure. */
      if (e.error !== "aborted" && e.error !== "no-speech") setError(e.error);
      setListening(false);
    };
    rec.onend = () => setListening(false);
    ref.current = rec;
    setError(null);
    rec.start();
    setListening(true);
  }, []);

  const reset = useCallback(() => {
    setHeard("");
    setInterim("");
    setError(null);
  }, []);

  useEffect(() => () => ref.current?.stop(), []);

  return { supported, listening, heard, interim, error, start, stop, reset, setHeard };
}

function speak(text: string, onEnd?: () => void) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-GB";
  /* Slightly under natural pace: this is for shadowing, so it has to be
     followable rather than realistic. */
  utterance.rate = 0.92;
  const voice = window.speechSynthesis
    .getVoices()
    .find((v) => v.lang === "en-GB" || v.lang.startsWith("en-GB"));
  if (voice) utterance.voice = voice;
  if (onEnd) utterance.onend = onEnd;
  window.speechSynthesis.speak(utterance);
}

/* -------------------------------------------------------------- the runner */

export function PracticeRunner({
  cards,
  title,
  backHref,
}: {
  cards: RunnerCard[];
  title: string;
  backHref: string;
}) {
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const [queue, setQueue] = useState<string[]>(() => cards.map((c) => c.id));
  const [position, setPosition] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [mode, setMode] = useState<"say" | "type" | "self">("self");
  const [typed, setTyped] = useState("");
  const [progress, setProgress] = useState<Record<string, SrsState>>({});
  const [elapsed, setElapsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ rated: number; again: number }>({ rated: 0, again: 0 });
  const [showVariants, setShowVariants] = useState(false);

  const speech = useSpeech();
  const card = byId.get(queue[position]);
  const finished = position >= queue.length;

  /* The clock. Runs while the prompt is up and stops on the reveal, so the
     number under a card is how long the answer actually took. */
  useEffect(() => {
    if (revealed || finished) return;
    setElapsed(0);
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(timer);
  }, [position, revealed, finished]);

  const spoken = mode === "type" ? typed : `${speech.heard} ${speech.interim}`.trim();
  const check = useMemo(
    () => (card && spoken.trim() ? checkAnswer(spoken, card) : null),
    [card, spoken],
  );

  const reveal = useCallback(() => {
    speech.stop();
    setRevealed(true);
  }, [speech]);

  const nextCard = useCallback(() => {
    speech.reset();
    setTyped("");
    setMode("self");
    setRevealed(false);
    setShowVariants(false);
    window.speechSynthesis?.cancel();
    setPosition((p) => p + 1);
  }, [speech]);

  /** Drill the same card again without recording anything. */
  const repeat = useCallback(() => {
    speech.reset();
    setTyped("");
    setMode("self");
    setRevealed(false);
    setShowVariants(false);
    window.speechSynthesis?.cancel();
  }, [speech]);

  const rate = useCallback(
    async (rating: PracticeRating) => {
      if (!card || saving) return;
      setSaving(true);
      try {
        const res = await fetch("/api/practice/attempt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cardId: card.id,
            rating,
            mode: spoken.trim() ? mode : "self",
            coverage: check?.coverage ?? null,
            transcript: spoken.trim() || null,
            seconds: elapsed || null,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { progress: SrsState; requeue: boolean };
          setProgress((p) => ({ ...p, [card.id]: data.progress }));
          if (data.requeue) setQueue((q) => [...q, card.id]);
          setDone((d) => ({ rated: d.rated + 1, again: d.again + (rating === "AGAIN" ? 1 : 0) }));
        }
      } finally {
        setSaving(false);
        nextCard();
      }
    },
    [card, check, elapsed, mode, nextCard, saving, spoken],
  );

  /* Keyboard: space reveals, 1 to 4 rate, r repeats, l listens. Typing into the
     recall box must not trigger any of them. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      if (finished || !card) return;
      if (!revealed && (e.key === " " || e.key === "Enter")) {
        e.preventDefault();
        reveal();
        return;
      }
      if (revealed) {
        const found = RATINGS.find((r) => r.key === e.key);
        if (found) {
          e.preventDefault();
          void rate(found.value);
          return;
        }
        if (e.key.toLowerCase() === "r") {
          e.preventDefault();
          repeat();
        }
        if (e.key.toLowerCase() === "l") {
          e.preventDefault();
          speak(card.answer);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, finished, rate, repeat, reveal, revealed]);

  /* ------------------------------------------------------------- finished */

  if (finished || !card) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card className="p-8 text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-emerald-500/10 text-emerald-300">
            <Check size={22} />
          </div>
          <h1 className="text-lg font-semibold text-fg">Session finished</h1>
          <p className="mt-1 text-sm text-fg-subtle">
            {done.rated} card{done.rated === 1 ? "" : "s"} rehearsed
            {done.again > 0 && `, ${done.again} put back in the queue`}.
          </p>
          <p className="mx-auto mt-3 max-w-md text-xs text-fg-faint">
            Cards you rated Good or Easy will come back on their own schedule. Little and often
            beats one long session - the gap between rehearsals is what makes a phrase stick.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <ProgressLink href={backHref}>
              <span className="inline-flex h-8 items-center gap-1.5 rounded-control bg-surface-2 px-3 text-xs font-medium text-fg-muted ring-1 ring-inset ring-line hover:bg-surface-3 hover:text-fg">
                <ArrowLeft size={13} /> Back to {title}
              </span>
            </ProgressLink>
            <Button
              variant="primary"
              onClick={() => {
                setQueue(cards.map((c) => c.id));
                setPosition(0);
                setDone({ rated: 0, again: 0 });
                repeat();
              }}
            >
              Go through them again
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  /* ------------------------------------------------------------- practising */

  const kind = KIND_META[card.kind];
  const state = progress[card.id] ?? card.progress ?? NEW;
  const overtime = card.seconds != null && elapsed > card.seconds * 1.5;
  const verdict = check ? verdictOf(check) : null;

  return (
    <div className="mx-auto max-w-3xl">
      {/* Where we are, and the way out. */}
      <div className="mb-3 flex items-center gap-3">
        <ProgressLink
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs text-fg-subtle hover:text-fg"
        >
          <ArrowLeft size={13} /> {title}
        </ProgressLink>
        <div className="ml-auto flex items-center gap-2 text-2xs tabular-nums text-fg-faint">
          <span>
            {Math.min(position + 1, queue.length)} of {queue.length}
          </span>
          {card.seconds != null && (
            <span className={cn(overtime && "text-amber-300")}>
              {elapsed}s <span className="opacity-60">/ about {card.seconds}s</span>
            </span>
          )}
        </div>
      </div>
      <div className="mb-4 h-0.5 overflow-hidden rounded-full bg-white/5">
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{ width: `${(position / Math.max(1, queue.length)) * 100}%` }}
        />
      </div>

      <Card className="overflow-hidden">
        {/* ------------------------------------------------------ the prompt */}
        <div className="border-b border-line px-5 py-4">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Chip className={kind.chip}>{kind.label}</Chip>
            <span className="text-2xs text-fg-faint">{card.deckTitle}</span>
            {state.streak > 0 && (
              <span className="ml-auto text-2xs text-fg-faint">
                {state.streak} in a row{state.lapses > 0 && ` · ${state.lapses} lapse${state.lapses === 1 ? "" : "s"}`}
              </span>
            )}
          </div>
          <p className="text-[15px] font-medium leading-relaxed text-fg">{card.prompt}</p>
          {card.context && <p className="mt-1.5 text-xs text-fg-subtle">{card.context}</p>}
        </div>

        {!revealed ? (
          <div className="px-5 py-5">
            <p className="mb-4 text-xs text-fg-faint">{kind.cue}</p>

            {mode === "say" && (
              <div className="mb-4 rounded-control border border-line bg-surface-2 p-3">
                <div className="mb-2 flex items-center gap-2 text-2xs text-fg-subtle">
                  <span
                    className={cn(
                      "inline-block h-1.5 w-1.5 rounded-full",
                      speech.listening ? "animate-pulse bg-rose-400" : "bg-white/20",
                    )}
                  />
                  {speech.listening ? "Listening - speak normally" : "Stopped"}
                </div>
                <p className="min-h-[3.5rem] text-sm leading-relaxed text-fg-muted">
                  {speech.heard}
                  <span className="text-fg-faint">{speech.interim}</span>
                  {!speech.heard && !speech.interim && (
                    <span className="text-fg-faint">Nothing heard yet.</span>
                  )}
                </p>
                {speech.error && (
                  <p className="mt-2 text-2xs text-amber-300">
                    Microphone problem: {speech.error}. Type it instead, or check the browser has
                    permission.
                  </p>
                )}
              </div>
            )}

            {mode === "type" && (
              <textarea
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                rows={4}
                placeholder="Write it from memory, then check yourself."
                className="mb-4 w-full rounded-control border border-line bg-surface-2 px-3 py-2 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
              />
            )}

            <div className="flex flex-wrap items-center gap-2">
              {speech.supported && (
                <Button
                  variant={speech.listening ? "danger" : "secondary"}
                  onClick={() => {
                    if (speech.listening) {
                      speech.stop();
                    } else {
                      setMode("say");
                      speech.start();
                    }
                  }}
                >
                  {speech.listening ? <Square size={13} /> : <Mic size={13} />}
                  {speech.listening ? "Stop" : "Say it aloud"}
                </Button>
              )}
              {!speech.supported && (
                <span
                  className="inline-flex items-center gap-1.5 text-2xs text-fg-faint"
                  title="Speech recognition needs Chrome or Edge. Typing works everywhere."
                >
                  <MicOff size={12} /> No microphone in this browser
                </span>
              )}
              <Button variant="secondary" onClick={() => setMode(mode === "type" ? "self" : "type")}>
                <Pencil size={13} /> {mode === "type" ? "Hide the box" : "Type it instead"}
              </Button>
              <Button variant="primary" className="ml-auto" onClick={reveal}>
                Show the answer <span className="ml-1 opacity-60">space</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="px-5 py-5">
            {/* --------------------------------------------- what they said */}
            {spoken.trim() && check && verdict && (
              <div className="mb-4 rounded-control border border-line bg-surface-2 p-3">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                    What you said
                  </span>
                  <span className={cn("text-2xs font-medium", verdict.tone)}>{verdict.label}</span>
                </div>
                <p className="text-sm leading-relaxed text-fg-muted">{spoken}</p>
                <p className="mt-2 text-2xs text-fg-faint">
                  A keyword check, not a judgement of the answer. Beats about the CONTENT are
                  checked properly; beats about the DELIVERY - said first, kept brief, no apology -
                  cannot be, so judge those yourself and ignore the cross.
                </p>
              </div>
            )}

            {/* ------------------------------------------- the model answer */}
            <div className="mb-4">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                  The answer
                </span>
                <button
                  type="button"
                  onClick={() => speak(card.answer)}
                  title="Read it aloud in a British voice, then say it back over the top - shadowing"
                  className="inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-2xs text-fg-subtle hover:bg-white/5 hover:text-fg"
                >
                  <Volume2 size={13} /> Listen <span className="opacity-50">L</span>
                </button>
              </div>
              <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-fg">{card.answer}</p>
            </div>

            {/* ------------------------------------------------ the beats */}
            {card.keyPoints.length > 0 && (
              <div className="mb-4 rounded-control border border-line bg-surface-2 p-3">
                <p className="mb-2 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                  The beats it has to hit
                </p>
                <ul className="space-y-1">
                  {(check?.points ?? card.keyPoints.map((text) => ({ text, hit: false, score: 0 }))).map(
                    (point) => (
                      <li key={point.text} className="flex items-start gap-2 text-sm">
                        {spoken.trim() ? (
                          point.hit ? (
                            <Check size={14} className="mt-0.5 shrink-0 text-emerald-400" />
                          ) : (
                            <X size={14} className="mt-0.5 shrink-0 text-rose-400/70" />
                          )
                        ) : (
                          <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-fg-faint" />
                        )}
                        <span className={cn(spoken.trim() && !point.hit ? "text-fg-muted" : "text-fg-muted")}>
                          {point.text}
                        </span>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            )}

            {/* -------------------------------------------- other versions */}
            {card.variants.length > 0 && (
              <div className="mb-4">
                <button
                  type="button"
                  onClick={() => setShowVariants((v) => !v)}
                  className="text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle hover:text-fg"
                >
                  {showVariants ? "Hide" : "Show"} another way to say it ({card.variants.length})
                </button>
                {showVariants && (
                  <ul className="mt-2 space-y-2">
                    {card.variants.map((v) => (
                      <li
                        key={v}
                        className="flex items-start gap-2 rounded-control border border-line bg-surface-2 px-3 py-2 text-sm leading-relaxed text-fg-muted"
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
              </div>
            )}

            {/* ------------------------------------------------- pitfalls */}
            {card.pitfalls.length > 0 && (
              <div className="mb-4 rounded-control border border-rose-500/20 bg-rose-500/[0.04] p-3">
                <p className="mb-1.5 text-2xs font-semibold uppercase tracking-[0.06em] text-rose-300/80">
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
              <div className="mb-5 flex items-start gap-2 rounded-control border border-line bg-surface-2 p-3">
                <Lightbulb size={14} className="mt-0.5 shrink-0 text-amber-300/80" />
                <p className="text-sm leading-relaxed text-fg-muted">{card.notes}</p>
              </div>
            )}

            {/* --------------------------------------------------- rating */}
            <div className="border-t border-line pt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-2xs text-fg-subtle">How did that go?</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={repeat}
                    className="inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-2xs text-fg-subtle hover:bg-white/5 hover:text-fg"
                    title="Try this one again without recording anything"
                  >
                    <RotateCcw size={12} /> Say it again <span className="opacity-50">R</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => speak(card.answer, () => setMode("say"))}
                    className="inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-2xs text-fg-subtle hover:bg-white/5 hover:text-fg"
                    title="Hear it, then say it straight back over the top"
                  >
                    <Ear size={12} /> Shadow it
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {RATINGS.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    disabled={saving}
                    onClick={() => void rate(r.value)}
                    title={r.hint}
                    className={cn(
                      "flex flex-col items-center gap-0.5 rounded-control px-3 py-2 text-xs font-medium ring-1 ring-inset transition disabled:opacity-50",
                      r.className,
                    )}
                  >
                    <span>{r.label}</span>
                    <span className="text-2xs tabular-nums opacity-60">
                      {previewInterval(state, r.value)}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-center text-2xs text-fg-faint">
                Keys 1 to 4. The time under each button is when the card comes back.
              </p>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
