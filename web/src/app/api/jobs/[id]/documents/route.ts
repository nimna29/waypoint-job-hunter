import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";


export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Application artefacts written by Claude Code: the tailored CV profile
 * paragraph, a full tailored CV, or a cover letter. Stored as markdown so the
 * detail page can render them with a copy button.
 *
 * Re-posting the same `kind` supersedes the previous one and bumps `version`.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await req.json();

  const kind = String(body.kind ?? "").trim();
  const title = String(body.title ?? "").trim();
  const content = String(body.content ?? "");

  if (!kind || !title || !content) {
    return NextResponse.json(
      { error: "kind, title and content are all required." },
      { status: 400 },
    );
  }

  const job = await prisma.job.findUnique({ where: { id }, select: { id: true } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const previous = await prisma.document.findFirst({
    where: { jobId: id, kind },
    orderBy: { version: "desc" },
  });

  const doc = previous
    ? await prisma.document.update({
        where: { id: previous.id },
        data: { title, content, path: body.path ?? null, version: previous.version + 1 },
      })
    : await prisma.document.create({
        data: { jobId: id, kind, title, content, path: body.path ?? null },
      });

  await prisma.activity.create({
    data: {
      jobId: id,
      type: "DOCUMENT_GENERATED",
      message: `${title} ${previous ? `updated (v${doc.version})` : "generated"}`,
      meta: { kind },
    },
  });

  return NextResponse.json({ document: doc }, { status: previous ? 200 : 201 });
}

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const documents = await prisma.document.findMany({
    where: { jobId: id },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({ documents });
}
