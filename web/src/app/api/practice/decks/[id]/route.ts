import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Pin or unpin a deck. A pinned deck sits at the top of its tab - the deck for
 * the interview coming up (2026-11-10). Unpinning clears the date.
 */
const Body = z.object({ pinned: z.boolean() });

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }
  const deck = await prisma.practiceDeck.findUnique({ where: { id }, select: { id: true } });
  if (!deck) return NextResponse.json({ error: "No such deck" }, { status: 404 });

  const updated = await prisma.practiceDeck.update({
    where: { id },
    data: { pinnedAt: parsed.data.pinned ? new Date() : null },
    select: { id: true, pinnedAt: true },
  });
  return NextResponse.json({ id: updated.id, pinned: updated.pinnedAt !== null });
}
