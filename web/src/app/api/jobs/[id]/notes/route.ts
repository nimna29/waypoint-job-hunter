import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { appendMarkdown } from "@/lib/notes-append";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const body = z.object({
  markdown: z.string().min(1).max(200_000),
  title: z.string().trim().max(200).optional(),
  /** Who wrote it, for the dated line under the note. */
  source: z.string().trim().max(120).optional(),
});

/**
 * Append to the job's notes - the AI chat's "Save to notes". Same conversion,
 * same horizontal rule and same dated line as `npm run note:add`, and it only
 * ever appends. Returns the new document so an open editor can show it.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });

  const job = await prisma.job.findUnique({ where: { id }, select: { id: true, notesJson: true } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const { doc, text, blocks } = appendMarkdown(job.notesJson, parsed.data.markdown, {
    title: parsed.data.title,
    footer: parsed.data.source ? `From the AI chat (${parsed.data.source})` : "From the AI chat",
  });

  await prisma.job.update({
    where: { id },
    data: { notesJson: doc as unknown as Prisma.InputJsonObject, notesText: text },
  });
  await prisma.activity.create({
    data: {
      jobId: id,
      type: "NOTE_EDITED",
      message: parsed.data.title ? `Note added from the AI chat: ${parsed.data.title}` : "Note added from the AI chat",
      meta: { source: "chat", blocks },
    },
  });
  return NextResponse.json({ notesJson: doc });
}
