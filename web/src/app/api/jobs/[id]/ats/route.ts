import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { scoreJobCvs } from "@/lib/ats/run";

/** Reads the database and unzips files on every call - nothing to prerender. */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Current stored scores for a job's CVs. */
export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const scores = await prisma.atsScore.findMany({
    where: { jobId: id },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({ scores });
}

/**
 * Re-run the simulation. Used by the "Re-check" button, which exists because
 * the advert is not static: uploading a role profile after the CV was built
 * changes what the requirements are, and the score has to be recomputable
 * without rebuilding the document.
 */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;

  const job = await prisma.job.findUnique({ where: { id }, select: { id: true } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  try {
    const results = await scoreJobCvs(prisma, id);
    if (!results.length) {
      return NextResponse.json(
        { error: "No tailored CV is attached to this job yet." },
        { status: 400 },
      );
    }
    return NextResponse.json({
      scored: results.map((r) => ({
        attachmentId: r.attachmentId,
        filename: r.filename,
        score: r.report.score,
        band: r.report.band,
      })),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "ATS scoring failed" },
      { status: 400 },
    );
  }
}
