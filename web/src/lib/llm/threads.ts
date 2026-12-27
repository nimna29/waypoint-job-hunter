import type { ChatMessage, ChatThread, LlmProvider } from "@prisma/client";
import { prisma } from "@/lib/db";
import { buildSystemPrompt, type BlockReport } from "./context";
import { toPublic } from "./providers";
import type { PublicProvider } from "./catalog";

/**
 * A chat as the browser receives it. One shape for the page, the drawer on the
 * job page and the API, so the three cannot drift.
 */

export type PublicMessage = {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  thinking: string | null;
  providerName: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
  status: string;
  error: string | null;
  createdAt: string;
};

export type ThreadJob = {
  id: string;
  title: string;
  company: string;
  track: string;
  fitScore: number | null;
};

export type PublicThread = {
  id: string;
  title: string;
  jobId: string | null;
  jobLabel: string | null;
  job: ThreadJob | null;
  providerId: string | null;
  provider: PublicProvider | null;
  model: string | null;
  context: string[];
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ContextReport = { blocks: BlockReport[]; tokens: number };

export type ThreadPayload = {
  thread: PublicThread;
  messages: PublicMessage[];
  contextReport: ContextReport;
};

export const toPublicMessage = (m: ChatMessage): PublicMessage => ({
  id: m.id,
  role: m.role,
  content: m.content,
  thinking: m.thinking,
  providerName: m.providerName,
  model: m.model,
  inputTokens: m.inputTokens,
  outputTokens: m.outputTokens,
  durationMs: m.durationMs,
  status: m.status,
  error: m.error,
  createdAt: m.createdAt.toISOString(),
});

type ThreadRow = ChatThread & {
  provider: LlmProvider | null;
  job: { id: string; title: string; company: string; track: string; fitScore: number | null } | null;
};

export const toPublicThread = (t: ThreadRow): PublicThread => ({
  id: t.id,
  title: t.title,
  jobId: t.jobId,
  jobLabel: t.jobLabel,
  job: t.job,
  providerId: t.providerId,
  provider: t.provider ? toPublic(t.provider) : null,
  model: t.model,
  context: t.context,
  pinned: t.pinned,
  archived: t.archived,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
});

export const THREAD_INCLUDE = {
  provider: true,
  job: { select: { id: true, title: true, company: true, track: true, fitScore: true } },
} as const;

export async function threadPayload(id: string): Promise<ThreadPayload | null> {
  const t = await prisma.chatThread.findUnique({
    where: { id },
    include: { ...THREAD_INCLUDE, messages: { orderBy: { createdAt: "asc" } } },
  });
  if (!t) return null;
  const { blocks, tokens } = await buildSystemPrompt(t);
  return {
    thread: toPublicThread(t),
    messages: t.messages.map(toPublicMessage),
    contextReport: { blocks, tokens },
  };
}

/** The thread list - newest first, pinned on top, with a preview line. */
export async function listThreads(opts: { jobId?: string; archived?: boolean; take?: number } = {}) {
  const rows = await prisma.chatThread.findMany({
    where: { archived: opts.archived ?? false, ...(opts.jobId ? { jobId: opts.jobId } : {}) },
    orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
    take: opts.take ?? 200,
    include: {
      job: { select: { id: true, title: true, company: true } },
      _count: { select: { messages: true } },
      messages: { orderBy: { createdAt: "desc" }, take: 1, select: { content: true, role: true } },
    },
  });
  return rows.map((t) => ({
    id: t.id,
    title: t.title,
    jobId: t.jobId,
    jobLabel: t.job ? `${t.job.title} - ${t.job.company}` : t.jobLabel,
    jobGone: Boolean(t.jobLabel && !t.jobId),
    pinned: t.pinned,
    archived: t.archived,
    messageCount: t._count.messages,
    preview: t.messages[0]?.content.replace(/\s+/g, " ").slice(0, 120) ?? "",
    updatedAt: t.updatedAt.toISOString(),
  }));
}
export type ThreadListItem = Awaited<ReturnType<typeof listThreads>>[number];
