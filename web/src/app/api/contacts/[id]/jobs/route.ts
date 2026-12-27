import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Attach a job to a person, or detach it.
 *
 * The link is the whole reason the network sits inside this app rather than in
 * a notes file: "I got this job from them" is the sentence that makes outreach
 * worth doing, and it is only provable if the two records know about each other.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await req.json();

  const jobId = String(body.jobId ?? "").trim();
  if (!jobId) return NextResponse.json({ error: "Pick a job to link." }, { status: 400 });

  const [contact, job] = await Promise.all([
    prisma.contact.findUnique({ where: { id }, select: { id: true } }),
    prisma.job.findUnique({ where: { id: jobId }, select: { id: true, title: true } }),
  ]);
  if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const note = String(body.note ?? "").trim() || null;

  // Upsert rather than create: linking the same job twice is a double-click,
  // not an error worth showing them.
  const link = await prisma.contactJob.upsert({
    where: { contactId_jobId: { contactId: id, jobId } },
    create: { contactId: id, jobId, note },
    update: note ? { note } : {},
  });

  return NextResponse.json({ link });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const jobId = searchParams.get("jobId")?.trim();
  if (!jobId) return NextResponse.json({ error: "Which job?" }, { status: 400 });

  await prisma.contactJob
    .delete({ where: { contactId_jobId: { contactId: id, jobId } } })
    .catch(() => null);

  return NextResponse.json({ ok: true });
}
