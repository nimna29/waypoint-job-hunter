import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Search the practice decks by title or blurb - the "Link a deck" box on a job
 * page. With `jobId`, each deck says whether it is already on that job (written
 * for it or linked), so the picker can show it greyed out rather than hide it.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();
  const jobId = searchParams.get("jobId") ?? undefined;

  const decks = await prisma.practiceDeck.findMany({
    where: q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" } },
            { blurb: { contains: q, mode: "insensitive" } },
          ],
        }
      : {},
    orderBy: [{ track: "asc" }, { order: "asc" }, { title: "asc" }],
    take: 60,
    select: {
      id: true,
      title: true,
      track: true,
      pinnedAt: true,
      jobId: true,
      _count: { select: { cards: { where: { archived: false } } } },
      jobLinks: jobId ? { where: { jobId }, select: { jobId: true } } : false,
    },
  });

  return NextResponse.json({
    decks: decks
      .filter((d) => d._count.cards > 0)
      .map((d) => ({
        id: d.id,
        title: d.title,
        track: d.track,
        count: d._count.cards,
        pinned: d.pinnedAt !== null,
        onJob: jobId ? d.jobId === jobId || (d.jobLinks?.length ?? 0) > 0 : false,
      })),
  });
}
