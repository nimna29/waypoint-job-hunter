/**
 * The scheduler behind the practice tracks.
 *
 * The ask was "I want to practise even the same sentences until I remember
 * it", which is a scheduling problem rather than a listing problem. A list of
 * 150 cards read top to bottom teaches the first ten and nothing else; what
 * actually fixes a phrase is meeting it again just as it starts to fade.
 *
 * This is SM-2, the algorithm behind every spaced-repetition system, reduced to
 * what four buttons need. Deliberately deterministic: the same history always
 * produces the same interval, so a streak means something and a due count can be
 * trusted.
 *
 * The four ratings and what they mean out loud:
 *   AGAIN  could not produce it. Back in this same session.
 *   HARD   got there, but it was a struggle. Comes back soon.
 *   GOOD   said it properly. The normal answer.
 *   EASY   said it without thinking. Push it a long way out.
 */
import type { PracticeRating } from "@prisma/client";

/** What a card's progress row holds before a rehearsal is applied. */
export type SrsState = {
  reps: number;
  lapses: number;
  ease: number;
  intervalDays: number;
  streak: number;
};

export type SrsResult = SrsState & {
  dueAt: Date;
  /** True when the card should be shown again before this session ends. */
  requeue: boolean;
};

export const NEW_STATE: SrsState = { reps: 0, lapses: 0, ease: 2.5, intervalDays: 0, streak: 0 };

/** Ease never drops below this, or a card that was hard once is punished forever. */
const MIN_EASE = 1.3;
const MAX_EASE = 3.0;
/** Two years. Past this the card is effectively learned and the exact date stops mattering. */
const MAX_INTERVAL = 730;

/**
 * The first two intervals are fixed rather than computed, because a brand new
 * card has no history for the ease factor to act on. One day, then three.
 */
function firstInterval(rating: PracticeRating): number {
  switch (rating) {
    case "AGAIN":
      return 0;
    case "HARD":
      return 0.5;
    case "GOOD":
      return 1;
    case "EASY":
      return 3;
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function schedule(state: SrsState, rating: PracticeRating, now = new Date()): SrsResult {
  const ease = clamp(
    state.ease +
      (rating === "AGAIN" ? -0.2 : rating === "HARD" ? -0.15 : rating === "EASY" ? 0.15 : 0),
    MIN_EASE,
    MAX_EASE,
  );

  let intervalDays: number;
  if (rating === "AGAIN") {
    /* A lapse resets the interval rather than shortening it. Something that has
       just been forgotten is not "nearly known" - it is new again. */
    intervalDays = 0;
  } else if (state.reps === 0 || state.intervalDays === 0) {
    intervalDays = firstInterval(rating);
  } else if (rating === "HARD") {
    intervalDays = state.intervalDays * 1.2;
  } else if (rating === "EASY") {
    intervalDays = state.intervalDays * ease * 1.3;
  } else {
    intervalDays = state.intervalDays * ease;
  }

  intervalDays = Math.min(MAX_INTERVAL, Math.round(intervalDays * 100) / 100);

  /* An AGAIN comes back in ten minutes, which in practice means later in this
     same session - that is the whole point of the button. */
  const dueAt = new Date(
    now.getTime() + (rating === "AGAIN" ? 10 * 60_000 : intervalDays * 86_400_000),
  );

  return {
    reps: state.reps + 1,
    lapses: state.lapses + (rating === "AGAIN" ? 1 : 0),
    ease,
    intervalDays,
    streak: rating === "AGAIN" ? 0 : state.streak + 1,
    dueAt,
    requeue: rating === "AGAIN",
  };
}

/**
 * How long until this card comes back, for the label on the button.
 * The four buttons show their own consequences, so a rating is never a guess.
 */
export function previewInterval(state: SrsState, rating: PracticeRating): string {
  const { intervalDays } = schedule(state, rating);
  if (rating === "AGAIN") return "10m";
  if (intervalDays < 1) return `${Math.round(intervalDays * 24)}h`;
  if (intervalDays < 30) return `${Math.round(intervalDays)}d`;
  if (intervalDays < 365) return `${Math.round(intervalDays / 30)}mo`;
  return `${(intervalDays / 365).toFixed(1)}y`;
}

/**
 * Where a card sits, for the counters and the colour of a deck's progress bar.
 *
 * "Learned" is set at an interval of three weeks rather than at a number of
 * repetitions: what matters is that it survived a gap, not that it was answered
 * five times in one evening.
 */
export type Stage = "new" | "learning" | "known" | "learned";

export function stageOf(state: { reps: number; intervalDays: number } | null | undefined): Stage {
  if (!state || state.reps === 0) return "new";
  if (state.intervalDays >= 21) return "learned";
  if (state.intervalDays >= 3) return "known";
  return "learning";
}

export const STAGE_META: Record<Stage, { label: string; dot: string; bar: string }> = {
  new: { label: "Not started", dot: "bg-white/20", bar: "bg-white/15" },
  learning: { label: "Learning", dot: "bg-amber-400", bar: "bg-amber-500" },
  known: { label: "Getting there", dot: "bg-sky-400", bar: "bg-sky-500" },
  learned: { label: "Learned", dot: "bg-emerald-400", bar: "bg-emerald-500" },
};
