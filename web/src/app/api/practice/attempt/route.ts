import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { NEW_STATE, schedule } from "@/lib/practice/srs";

export const dynamic = "force-dynamic";

/**
 * One rehearsal of one card.
 *
 * The attempt row is append-only history; the progress row is the scheduler's
 * state. Both are written here so a session cannot record a rating without
 * moving the card's due date, which would leave the counters lying.
 */
const Body = z.object({
  cardId: z.string().min(1),
  rating: z.enum(["AGAIN", "HARD", "GOOD", "EASY"]),
  mode: z.enum(["say", "type", "self"]).default("self"),
  /** 0-1. Null when the card was revealed without an attempt being captured. */
  coverage: z.number().min(0).max(1).nullable().optional(),
  transcript: z.string().max(20_000).nullable().optional(),
  seconds: z.number().int().min(0).max(3600).nullable().optional(),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }
  const { cardId, rating, mode, coverage, transcript, seconds } = parsed.data;

  const card = await prisma.practiceCard.findUnique({
    where: { id: cardId },
    select: { id: true, progress: true },
  });
  if (!card) return NextResponse.json({ error: "No such card" }, { status: 404 });

  const state = card.progress ?? NEW_STATE;
  const next = schedule(
    {
      reps: state.reps,
      lapses: state.lapses,
      ease: state.ease,
      intervalDays: state.intervalDays,
      streak: state.streak,
    },
    rating,
  );

  /* Best coverage only ever climbs. A rushed run-through on a card they already
     knows should not erase the evidence that they once said it in full. */
  const bestCoverage =
    coverage == null
      ? (card.progress?.bestCoverage ?? null)
      : Math.max(coverage, card.progress?.bestCoverage ?? 0);

  const [, progress] = await prisma.$transaction([
    prisma.practiceAttempt.create({
      data: {
        cardId,
        rating,
        mode,
        coverage: coverage ?? null,
        transcript: transcript?.trim() || null,
        seconds: seconds ?? null,
      },
    }),
    prisma.practiceProgress.upsert({
      where: { cardId },
      create: {
        cardId,
        reps: next.reps,
        lapses: next.lapses,
        ease: next.ease,
        intervalDays: next.intervalDays,
        streak: next.streak,
        dueAt: next.dueAt,
        lastRating: rating,
        bestCoverage,
        lastPractisedAt: new Date(),
      },
      update: {
        reps: next.reps,
        lapses: next.lapses,
        ease: next.ease,
        intervalDays: next.intervalDays,
        streak: next.streak,
        dueAt: next.dueAt,
        lastRating: rating,
        bestCoverage,
        lastPractisedAt: new Date(),
      },
    }),
  ]);

  return NextResponse.json({ progress, requeue: next.requeue });
}
