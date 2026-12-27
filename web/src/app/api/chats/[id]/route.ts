import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { CONTEXT_BLOCKS, JOB_ONLY_BLOCKS } from "@/lib/llm/catalog";
import { threadPayload } from "@/lib/llm/threads";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const payload = await threadPayload(id);
  if (!payload) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(payload);
}

const patchBody = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  providerId: z.string().nullable().optional(),
  model: z.string().trim().max(200).nullable().optional(),
  context: z.array(z.enum(CONTEXT_BLOCKS.map((b) => b.id) as [string, ...string[]])).optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  /** Attach a job from the board (2026-11-09), or null to detach it. */
  jobId: z.string().min(1).max(64).nullable().optional(),
});

/** Rename, switch model, switch context blocks on and off, attach a job, pin, archive. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = patchBody.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const b = parsed.data;
  const current = await prisma.chatThread.findUnique({ where: { id }, select: { id: true, context: true } });
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const data: Prisma.ChatThreadUncheckedUpdateInput = {};
  if (b.title !== undefined) data.title = b.title;
  if (b.context !== undefined) data.context = [...new Set(b.context)];
  if (b.pinned !== undefined) data.pinned = b.pinned;
  if (b.archived !== undefined) data.archived = b.archived;
  if (b.model !== undefined) data.model = b.model || null;
  if (b.providerId !== undefined) {
    const p = b.providerId ? await prisma.llmProvider.findUnique({ where: { id: b.providerId } }) : null;
    if (b.providerId && !p) return NextResponse.json({ error: "No such connection" }, { status: 400 });
    data.providerId = p?.id ?? null;
    /* An agent session holds only what was said while that agent answered; on
       a change of connection the next agent turn starts afresh from the
       transcript instead (lib/agents/chat-agent.ts). */
    data.agentSessionId = null;
    // Switching connection without naming a model starts on that connection's own.
    if (b.model === undefined) data.model = p?.model || null;
  }

  if (b.jobId !== undefined) {
    const job = b.jobId
      ? await prisma.job.findUnique({ where: { id: b.jobId }, select: { id: true, title: true, company: true } })
      : null;
    if (b.jobId && !job) return NextResponse.json({ error: "No such job" }, { status: 400 });
    data.jobId = job?.id ?? null;
    data.jobLabel = job ? (job.company ? `${job.title} - ${job.company}` : job.title) : null;
    /* The job's own blocks follow it, unless this request says what it wants:
       attaching switches the advert on, detaching drops everything that only
       means something with a job. */
    if (b.context === undefined) {
      const ctx = new Set(current.context);
      if (job) ctx.add("job");
      else for (const k of JOB_ONLY_BLOCKS) ctx.delete(k);
      data.context = [...ctx];
    } else if (!job) {
      data.context = [...new Set(b.context)].filter((k) => !JOB_ONLY_BLOCKS.has(k));
    }
  }

  await prisma.chatThread.update({ where: { id }, data });
  return NextResponse.json(await threadPayload(id));
}

/** Permanent. Every message goes with it; the job it was about does not move. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const t = await prisma.chatThread.findUnique({ where: { id }, select: { id: true } });
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await prisma.chatThread.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
