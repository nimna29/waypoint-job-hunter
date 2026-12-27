import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Link a whole practice deck to a job, or unlink it. The deck then shows in the
 * job page's Interview prep panel and its cards join that job's "Drill all".
 *
 * Linking twice is harmless. Unlinking removes the link only - the deck, its
 * cards and their progress on them are untouched. A deck written FOR the job
 * (PracticeDeck.jobId) is not a link and cannot be unlinked here.
 */
const Body = z.object({ jobId: z.string().min(1) });

async function parse(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await parse(req);
  if (!body) return NextResponse.json({ error: "jobId is required" }, { status: 400 });

  const [deck, job] = await Promise.all([
    prisma.practiceDeck.findUnique({ where: { id }, select: { id: true, title: true, jobId: true } }),
    prisma.job.findUnique({ where: { id: body.jobId }, select: { id: true } }),
  ]);
  if (!deck) return NextResponse.json({ error: "No such deck" }, { status: 404 });
  if (!job) return NextResponse.json({ error: "No such job" }, { status: 404 });
  if (deck.jobId === job.id) return NextResponse.json({ ok: true, already: true });

  const existing = await prisma.practiceDeckJob.findUnique({
    where: { deckId_jobId: { deckId: deck.id, jobId: job.id } },
  });
  if (!existing) {
    await prisma.practiceDeckJob.create({ data: { deckId: deck.id, jobId: job.id } });
    await prisma.activity.create({
      data: {
        jobId: job.id,
        type: "NOTE_EDITED",
        message: `Interview deck linked: ${deck.title}`,
        meta: { deckId: deck.id },
      },
    });
  }
  return NextResponse.json({ ok: true, already: Boolean(existing) });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await parse(req);
  if (!body) return NextResponse.json({ error: "jobId is required" }, { status: 400 });
  const { count } = await prisma.practiceDeckJob.deleteMany({
    where: { deckId: id, jobId: body.jobId },
  });
  return NextResponse.json({ ok: true, removed: count });
}
