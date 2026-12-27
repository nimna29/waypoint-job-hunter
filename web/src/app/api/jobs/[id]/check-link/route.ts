import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { plain, runScript } from "@/lib/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/jobs/<id>/check-link - "Read the posting again" on a job whose
 * advert could not be read (2026-11-22, queue item 9). Runs
 * `npm run jobs:check-links -- --job <id> --write`: fetch the posting, record
 * whether it opened, and fill the blank fields (the description first) from
 * the page when it does. A site that blocks it still blocks it - the banner
 * then says so again, and a PDF is the way in.
 */
export async function POST(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const job = await prisma.job.findUnique({ where: { id }, select: { id: true, applyUrl: true } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!job.applyUrl) return NextResponse.json({ error: "This job has no link to read. Add one, or upload the posting as a PDF." }, { status: 400 });

  const run = await runScript("jobs-check-links", ["--job", id, "--write"], 120_000);
  const after = await prisma.job.findUnique({
    where: { id },
    select: { linkCheck: true, linkCheckNote: true, description: true },
  });
  const read = Boolean(after?.description?.trim());
  return NextResponse.json({
    ok: run.ok,
    read,
    linkCheck: after?.linkCheck ?? null,
    note: read
      ? "Read it - the description and any blank fields are filled in."
      : after?.linkCheckNote || plain(run.output).split("\n").filter(Boolean).slice(-2).join(" ").slice(0, 300) || "It still could not be read.",
  });
}
