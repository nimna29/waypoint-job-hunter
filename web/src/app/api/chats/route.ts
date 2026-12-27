import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { CONTEXT_BLOCKS, defaultContext, startsLight } from "@/lib/llm/catalog";
import { defaultProvider, toPublic } from "@/lib/llm/providers";
import { listThreads, threadPayload } from "@/lib/llm/threads";

export const dynamic = "force-dynamic";

/** The chats, newest first. `?jobId=` for the ones about one job. */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const threads = await listThreads({
    jobId: searchParams.get("jobId") ?? undefined,
    archived: searchParams.get("archived") === "1",
  });
  return NextResponse.json({ threads });
}

const createBody = z.object({
  jobId: z.string().optional().nullable(),
  providerId: z.string().optional().nullable(),
  model: z.string().trim().max(200).optional().nullable(),
  title: z.string().trim().max(120).optional(),
  context: z.array(z.enum(CONTEXT_BLOCKS.map((b) => b.id) as [string, ...string[]])).optional(),
});

/**
 * Start a chat. Opened from a job, it is linked to that job and the job's
 * details go into its context from the first message.
 */
export async function POST(req: Request) {
  const parsed = createBody.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const b = parsed.data;

  const job = b.jobId
    ? await prisma.job.findUnique({ where: { id: b.jobId }, select: { id: true, title: true, company: true } })
    : null;
  if (b.jobId && !job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const provider = b.providerId
    ? await prisma.llmProvider.findUnique({ where: { id: b.providerId } })
    : await defaultProvider();
  const light = startsLight(provider ? toPublic(provider) : null);

  const thread = await prisma.chatThread.create({
    data: {
      title: b.title || "New chat",
      jobId: job?.id ?? null,
      jobLabel: job ? `${job.title} - ${job.company}` : null,
      providerId: provider?.id ?? null,
      model: b.model || provider?.model || null,
      context: b.context ?? defaultContext(Boolean(job), light),
    },
  });
  return NextResponse.json(await threadPayload(thread.id), { status: 201 });
}
