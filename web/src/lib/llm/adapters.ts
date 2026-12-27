import type { LlmKind } from "@prisma/client";

/**
 * The three wire protocols, behind one interface.
 *
 *   ANTHROPIC          POST /v1/messages, server-sent events
 *   OPENAI_COMPATIBLE  POST /chat/completions, server-sent events - OpenAI,
 *                      Gemini, OpenRouter, Groq, Mistral, LM Studio, vLLM...
 *   OLLAMA             POST /api/chat, one JSON object per line. Native rather
 *                      than Ollama's /v1 because only the native API takes
 *                      num_ctx, and Ollama's default window is small enough to
 *                      silently cut a job description and a CV in half.
 *
 * Plain fetch, no SDKs: three small parsers are less to keep up to date than
 * three vendor libraries, and they all stream the same way into the chat.
 */

export type Conn = {
  kind: LlmKind;
  preset: string;
  baseUrl: string;
  key: string | null;
  contextWindow: number;
  maxTokens: number | null;
  temperature: number | null;
};

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "usage"; inputTokens?: number; outputTokens?: number }
  | { type: "stop"; reason: string | null };

export class LlmError extends Error {}

const trimSlash = (s: string) => s.replace(/\/+$/, "");

/**
 * Every provider wants user and assistant strictly alternating, starting with
 * the user, and several local chat templates break outright otherwise. A thread
 * can hold two user turns in a row (the reply in between failed), so they are
 * merged rather than sent as they are.
 */
export function normaliseTurns(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = [];
  for (const t of turns) {
    if (!t.content.trim()) continue;
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content += "\n\n" + t.content;
    else out.push({ ...t });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

/* ---------------------------------------------------------------- transport */

/*
 * What to do when nothing answers. "Is LM Studio running?" was the wrong
 * question on 2026-11-09: LM Studio was open with the model loaded, and only
 * its server switch was off - which the old message never mentioned.
 */
const START_HINT: Record<string, string> = {
  "LM Studio":
    " If LM Studio is open, its server may be stopped: Developer, Local Server, switch Status to Running.",
  Ollama: " Start Ollama from the Start menu, or run: ollama serve",
};

/** fetch, with the two failures they will actually meet turned into sentences. */
async function call(url: string, init: RequestInit, what: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store" });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    const cause = (err as { cause?: { code?: string; message?: string } }).cause;
    const code = cause?.code;
    if (code === "ECONNREFUSED") {
      throw new LlmError(`Nothing is answering at ${new URL(url).origin}. Is ${what} running?${START_HINT[what] ?? ""}`);
    }
    if (code === "ENOTFOUND") throw new LlmError(`Cannot find ${new URL(url).host}. Check the address.`);
    if ((err as Error).name === "TimeoutError") throw new LlmError(`${what} did not answer in time.`);
    throw new LlmError(`Could not reach ${what}: ${cause?.message ?? (err as Error).message}`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    let detail = body.slice(0, 400);
    try {
      const j = JSON.parse(body);
      detail = j?.error?.message ?? (typeof j?.error === "string" ? j.error : null) ?? j?.message ?? detail;
    } catch {
      /* not JSON */
    }
    const hint =
      res.status === 401 || res.status === 403
        ? " The API key was refused - check it in Settings."
        : res.status === 404
          ? " Check the model name and the address."
          : res.status === 429
            ? " Rate limited or out of credit."
            : "";
    throw new LlmError(`${what} answered ${res.status}: ${detail || res.statusText}.${hint}`);
  }
  return res;
}

/** The body as text chunks, decoded across chunk boundaries. */
async function* chunks(res: Response): AsyncGenerator<string> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield decoder.decode(value, { stream: true });
    }
    const tail = decoder.decode();
    if (tail) yield tail;
  } finally {
    reader.releaseLock();
  }
}

/** Server-sent events: `{ event, data }` per blank-line-separated block. */
async function* sse(res: Response): AsyncGenerator<{ event: string; data: string }> {
  let buf = "";
  for await (const c of chunks(res)) {
    buf += c.replace(/\r\n/g, "\n");
    let i: number;
    while ((i = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message";
      const data: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      }
      if (data.length) yield { event, data: data.join("\n") };
    }
  }
}

async function* ndjson(res: Response): AsyncGenerator<Record<string, unknown>> {
  let buf = "";
  for await (const c of chunks(res)) {
    buf += c;
    let i: number;
    while ((i = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield JSON.parse(line);
    }
  }
  if (buf.trim()) yield JSON.parse(buf);
}

/* --------------------------------------------------------------- the three */

const anthropicHeaders = (key: string | null) => ({
  "content-type": "application/json",
  "anthropic-version": "2023-06-01",
  ...(key ? { "x-api-key": key } : {}),
});

const bearer = (key: string | null): Record<string, string> =>
  key ? { authorization: `Bearer ${key}` } : {};

const NAMES: Record<LlmKind, string> = {
  ANTHROPIC: "the Anthropic API",
  OPENAI_COMPATIBLE: "the model server",
  OLLAMA: "Ollama",
  AGENT_CLI: "Claude Code",
};

/** Presets known to accept stream_options; some local servers reject unknown fields. */
const USAGE_IN_STREAM = new Set(["openai", "openrouter", "groq", "lmstudio"]);

export async function* streamChat(
  conn: Conn,
  req: { model: string; system: string; turns: ChatTurn[]; signal: AbortSignal },
): AsyncGenerator<StreamEvent> {
  const base = trimSlash(conn.baseUrl);
  const turns = normaliseTurns(req.turns);
  if (!turns.length) throw new LlmError("There is nothing to send.");
  // An agent CLI is not an HTTP model: lib/agents/chat-agent.ts answers for it.
  if (conn.kind === "AGENT_CLI") throw new LlmError("Claude Code answers through lib/agents, not this adapter.");
  if (!req.model) throw new LlmError("No model is chosen for this chat. Pick one above the message box.");
  const name = conn.kind === "OPENAI_COMPATIBLE" && conn.preset === "lmstudio" ? "LM Studio" : NAMES[conn.kind];

  if (conn.kind === "ANTHROPIC") {
    const res = await call(
      `${base}/v1/messages`,
      {
        method: "POST",
        signal: req.signal,
        headers: anthropicHeaders(conn.key),
        body: JSON.stringify({
          model: req.model,
          max_tokens: conn.maxTokens ?? 8192,
          stream: true,
          // Cached: the same profile and job go out with every message in a
          // chat, and a cache read costs a tenth of a fresh input token.
          ...(req.system
            ? { system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }] }
            : {}),
          messages: turns,
          ...(conn.temperature != null ? { temperature: conn.temperature } : {}),
        }),
      },
      name,
    );
    for await (const { data } of sse(res)) {
      let e: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      try {
        e = JSON.parse(data);
      } catch {
        continue;
      }
      if (e.type === "content_block_delta") {
        if (e.delta?.type === "text_delta") yield { type: "text", text: e.delta.text };
        else if (e.delta?.type === "thinking_delta") yield { type: "thinking", text: e.delta.thinking };
      } else if (e.type === "message_start") {
        const u = e.message?.usage ?? {};
        yield {
          type: "usage",
          inputTokens:
            (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
        };
      } else if (e.type === "message_delta") {
        if (e.usage?.output_tokens != null) yield { type: "usage", outputTokens: e.usage.output_tokens };
        if (e.delta?.stop_reason) yield { type: "stop", reason: e.delta.stop_reason };
      } else if (e.type === "error") {
        throw new LlmError(`${name}: ${e.error?.message ?? "stream error"}`);
      }
    }
    return;
  }

  if (conn.kind === "OLLAMA") {
    const res = await call(
      `${base}/api/chat`,
      {
        method: "POST",
        signal: req.signal,
        headers: { "content-type": "application/json", ...bearer(conn.key) },
        body: JSON.stringify({
          model: req.model,
          stream: true,
          messages: [...(req.system ? [{ role: "system", content: req.system }] : []), ...turns],
          options: {
            num_ctx: conn.contextWindow,
            ...(conn.temperature != null ? { temperature: conn.temperature } : {}),
            ...(conn.maxTokens ? { num_predict: conn.maxTokens } : {}),
          },
        }),
      },
      name,
    );
    for await (const e of ndjson(res)) {
      if (typeof e.error === "string") throw new LlmError(`Ollama: ${e.error}`);
      const m = e.message as { content?: string; thinking?: string } | undefined;
      if (m?.thinking) yield { type: "thinking", text: m.thinking };
      if (m?.content) yield { type: "text", text: m.content };
      if (e.done) {
        yield {
          type: "usage",
          inputTokens: e.prompt_eval_count as number | undefined,
          outputTokens: e.eval_count as number | undefined,
        };
        yield { type: "stop", reason: (e.done_reason as string) ?? null };
      }
    }
    return;
  }

  // OPENAI_COMPATIBLE
  const isOpenAI = conn.preset === "openai";
  const res = await call(
    `${base}/chat/completions`,
    {
      method: "POST",
      signal: req.signal,
      headers: { "content-type": "application/json", ...bearer(conn.key) },
      body: JSON.stringify({
        model: req.model,
        stream: true,
        messages: [...(req.system ? [{ role: "system", content: req.system }] : []), ...turns],
        ...(conn.temperature != null ? { temperature: conn.temperature } : {}),
        // OpenAI's newer models refuse max_tokens and want max_completion_tokens.
        ...(conn.maxTokens ? (isOpenAI ? { max_completion_tokens: conn.maxTokens } : { max_tokens: conn.maxTokens }) : {}),
        ...(USAGE_IN_STREAM.has(conn.preset) ? { stream_options: { include_usage: true } } : {}),
      }),
    },
    name,
  );
  for await (const { data } of sse(res)) {
    if (data === "[DONE]") break;
    let e: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      e = JSON.parse(data);
    } catch {
      continue;
    }
    if (e.error) throw new LlmError(`${name}: ${e.error.message ?? JSON.stringify(e.error)}`);
    const choice = e.choices?.[0];
    const d = choice?.delta ?? {};
    // DeepSeek and LM Studio send reasoning_content; OpenRouter sends reasoning.
    const thinking = d.reasoning_content ?? d.reasoning;
    if (typeof thinking === "string" && thinking) yield { type: "thinking", text: thinking };
    if (typeof d.content === "string" && d.content) yield { type: "text", text: d.content };
    if (choice?.finish_reason) yield { type: "stop", reason: choice.finish_reason };
    if (e.usage) {
      yield { type: "usage", inputTokens: e.usage.prompt_tokens, outputTokens: e.usage.completion_tokens };
    }
  }
}

/* ------------------------------------------------------------------ models */

export type ModelInfo = { id: string; label?: string };

/** Things in an OpenAI-style model list that cannot hold a conversation. */
const NOT_CHAT = /embed|tts|whisper|dall-e|davinci|babbage|moderation|transcribe|audio|realtime|image|search|rerank/i;

/**
 * The models a provider offers. This is also the connection test: it proves the
 * address and the key without spending a single token.
 */
export async function listModels(conn: Conn): Promise<ModelInfo[]> {
  if (conn.kind === "AGENT_CLI") throw new LlmError("Claude Code is tested by checkClaude() in lib/agents/claude-code.ts.");
  const base = trimSlash(conn.baseUrl);
  const signal = AbortSignal.timeout(15000);
  const name = conn.kind === "OPENAI_COMPATIBLE" && conn.preset === "lmstudio" ? "LM Studio" : NAMES[conn.kind];

  if (conn.kind === "ANTHROPIC") {
    const res = await call(`${base}/v1/models?limit=100`, { signal, headers: anthropicHeaders(conn.key) }, name);
    const j = await res.json();
    return (j.data ?? []).map((m: { id: string; display_name?: string }) => ({ id: m.id, label: m.display_name }));
  }

  if (conn.kind === "OLLAMA") {
    const res = await call(`${base}/api/tags`, { signal, headers: bearer(conn.key) }, name);
    const j = await res.json();
    return (j.models ?? []).map((m: { name: string; details?: { parameter_size?: string } }) => ({
      id: m.name,
      label: m.details?.parameter_size ? `${m.name} (${m.details.parameter_size})` : m.name,
    }));
  }

  const res = await call(`${base}/models`, { signal, headers: bearer(conn.key) }, name);
  const j = await res.json();
  const ids: string[] = (j.data ?? j.models ?? [])
    .map((m: { id?: string; name?: string }) => (m.id ?? m.name ?? "").replace(/^models\//, ""))
    .filter((id: string) => id && !NOT_CHAT.test(id));
  return [...new Set(ids)].sort().map((id) => ({ id }));
}
