import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { streamChat, LlmError, type ChatTurn } from "@/lib/llm/adapters";
import { estimateTokens, formatTokens, splitThinking } from "@/lib/llm/catalog";
import { buildSystemPrompt } from "@/lib/llm/context";
import { resolveKey } from "@/lib/llm/providers";
import { toPublicMessage } from "@/lib/llm/threads";
import { agentBusy, agentReply } from "@/lib/agents/chat-agent";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const body = z.object({
  content: z.string().max(200_000).optional(),
  /** Throw away the last reply and ask again. */
  regenerate: z.boolean().optional(),
});

/** A chat title from the first thing they asked. */
function titleFrom(text: string) {
  const first = text.replace(/\s+/g, " ").trim();
  return first.length > 60 ? first.slice(0, 57).trimEnd() + "..." : first || "New chat";
}

/**
 * Send a message and stream the reply back.
 *
 * The response is newline-delimited JSON, one event per line:
 *   { type: "start", userMessage, dropped }   the saved question, and how many
 *                                            old messages were left out to fit
 *   { type: "text", text }                   a piece of the answer
 *   { type: "thinking", text }               a piece of a reasoning model's thinking
 *   { type: "done", message }                the saved reply
 *   { type: "error", error, message }        the provider failed; what came is saved
 *
 * Pressing stop closes the request, which aborts the upstream call; whatever
 * had arrived is saved as a "stopped" reply rather than thrown away.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { content, regenerate } = parsed.data;

  const thread = await prisma.chatThread.findUnique({ where: { id }, include: { provider: true } });
  if (!thread) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const provider = thread.provider;
  if (!provider) {
    return NextResponse.json(
      { error: "No AI connection is chosen for this chat. Add one under Settings - AI models, then pick it above the message box." },
      { status: 400 },
    );
  }
  if (!provider.enabled) {
    return NextResponse.json({ error: `"${provider.name}" is switched off in Settings.` }, { status: 400 });
  }
  const isAgent = provider.kind === "AGENT_CLI";
  if (isAgent && agentBusy(id)) {
    return NextResponse.json({ error: "The agent is still answering in this chat. Wait for it, or press stop." }, { status: 409 });
  }
  const model = thread.model || provider.model;
  const key = isAgent ? null : resolveKey(provider);

  /* ---- the question ---- */
  let userMessage = null;
  if (regenerate) {
    const last = await prisma.chatMessage.findFirst({ where: { threadId: id }, orderBy: { createdAt: "desc" } });
    if (last?.role === "ASSISTANT") await prisma.chatMessage.delete({ where: { id: last.id } });
  } else {
    if (!content?.trim()) return NextResponse.json({ error: "The message is empty." }, { status: 400 });
    userMessage = await prisma.chatMessage.create({ data: { threadId: id, role: "USER", content: content.trim() } });
    if (thread.title === "New chat") {
      await prisma.chatThread.update({ where: { id }, data: { title: titleFrom(content) } });
    }
  }

  /* An agent CLI (Claude Code) keeps its own session, so it is given the
     question, not the history - lib/agents/chat-agent.ts. */
  if (isAgent) {
    const prompt = regenerate
      ? (await prisma.chatMessage.findFirst({ where: { threadId: id, role: "USER" }, orderBy: { createdAt: "desc" } }))?.content
      : content!.trim();
    if (!prompt) return NextResponse.json({ error: "There is no question to answer again." }, { status: 400 });
    return agentReply({ req, thread, provider, userMessage, prompt, regenerate: Boolean(regenerate) });
  }

  /* ---- what fits ---- */
  const { system, tokens: systemTokens } = await buildSystemPrompt(thread);
  const window = provider.contextWindow;
  const reserve = Math.min(provider.maxTokens ?? 4096, Math.floor(window / 4));
  const budget = window - reserve - systemTokens;
  if (budget < 300) {
    return NextResponse.json(
      {
        error:
          `The context switched on is about ${formatTokens(systemTokens)} tokens, and ${provider.name} has a ${formatTokens(window)}-token window. ` +
          "Switch off a context block (the CV evidence bank is the largest), or raise the context window in Settings if the model allows it.",
        userMessage: userMessage ? toPublicMessage(userMessage) : null,
      },
      { status: 400 },
    );
  }

  const history = await prisma.chatMessage.findMany({
    where: { threadId: id, NOT: { status: "error" } },
    orderBy: { createdAt: "asc" },
    select: { role: true, content: true },
  });
  const turns: ChatTurn[] = [];
  let used = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    // Thinking is never sent back - it is the model's scratch paper, and costly.
    const text = h.role === "ASSISTANT" ? splitThinking(h.content).answer : h.content;
    const t = estimateTokens(text) + 4;
    if (used + t > budget && turns.length > 0) break;
    used += t;
    turns.unshift({ role: h.role === "USER" ? "user" : "assistant", content: text });
  }
  const dropped = history.length - turns.length;

  /* ---- stream ---- */
  const upstream = new AbortController();
  req.signal.addEventListener("abort", () => upstream.abort());
  const started = Date.now();
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: unknown) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
        } catch {
          /* the browser has gone - keep going so the reply is still saved */
        }
      };
      send({ type: "start", userMessage: userMessage ? toPublicMessage(userMessage) : null, dropped });

      let text = "";
      let thinking = "";
      let inputTokens: number | undefined;
      let outputTokens: number | undefined;
      let stopReason: string | null = null;
      let failure: string | null = null;

      try {
        for await (const e of streamChat(
          {
            kind: provider.kind,
            preset: provider.preset,
            baseUrl: provider.baseUrl,
            key,
            contextWindow: provider.contextWindow,
            maxTokens: provider.maxTokens,
            temperature: provider.temperature,
          },
          { model, system, turns, signal: upstream.signal },
        )) {
          if (e.type === "text") {
            text += e.text;
            send(e);
          } else if (e.type === "thinking") {
            thinking += e.text;
            send(e);
          } else if (e.type === "usage") {
            if (e.inputTokens != null) inputTokens = e.inputTokens;
            if (e.outputTokens != null) outputTokens = e.outputTokens;
          } else if (e.type === "stop") {
            stopReason = e.reason;
          }
        }
      } catch (err) {
        if (!upstream.signal.aborted) {
          failure = err instanceof LlmError || err instanceof Error ? err.message : String(err);
        }
      }

      const stopped = upstream.signal.aborted;
      const cut = !failure && !stopped && (stopReason === "max_tokens" || stopReason === "length");
      const status = failure ? "error" : stopped ? "stopped" : cut ? "cut" : "ok";

      // Nothing at all came back from a stop: there is nothing worth keeping.
      if (stopped && !text.trim() && !thinking.trim()) {
        controller.close();
        return;
      }

      const saved = await prisma.chatMessage.create({
        data: {
          threadId: id,
          role: "ASSISTANT",
          content: text,
          thinking: thinking || null,
          providerName: provider.name,
          model,
          inputTokens: inputTokens ?? null,
          outputTokens: outputTokens ?? null,
          durationMs: Date.now() - started,
          status,
          error:
            failure ??
            (cut ? "The reply hit the length limit. Ask it to continue, or raise Max reply length in Settings." : null),
        },
      });
      await prisma.chatThread.update({ where: { id }, data: { updatedAt: new Date() } });

      send(failure ? { type: "error", error: failure, message: toPublicMessage(saved) } : { type: "done", message: toPublicMessage(saved) });
      try {
        controller.close();
      } catch {
        /* already closed */
      }
    },
    cancel() {
      upstream.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
