import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * The two things the UI changes about a card outside a practice session:
 * starring it, and resetting its schedule so it comes back as though new.
 *
 * Reset keeps the attempt history - it moves the card back into the queue
 * without pretending the practice never happened.
 */
const Body = z.object({
  starred: z.boolean().optional(),
  reset: z.literal(true).optional(),
});

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }
  const { starred, reset } = parsed.data;

  const card = await prisma.practiceCard.findUnique({ where: { id }, select: { id: true } });
  if (!card) return NextResponse.json({ error: "No such card" }, { status: 404 });

  const progress = await prisma.practiceProgress.upsert({
    where: { cardId: id },
    create: { cardId: id, starred: starred ?? false },
    update: {
      ...(starred === undefined ? {} : { starred }),
      ...(reset
        ? {
            reps: 0,
            lapses: 0,
            ease: 2.5,
            intervalDays: 0,
            streak: 0,
            dueAt: new Date(),
            lastRating: null,
          }
        : {}),
    },
  });

  return NextResponse.json({ progress });
}
