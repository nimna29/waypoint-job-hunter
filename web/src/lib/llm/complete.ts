import type { LlmProvider } from "@prisma/client";
import { runClaude } from "@/lib/agents/claude-code";
import { streamChat } from "./adapters";
import { estimateTokens } from "./catalog";
import { defaultProvider, resolveKey } from "./providers";

/**
 * One question, one whole answer, from whichever connection the user made the
 * default - an API model, a model on this PC, or Claude Code. For the app's own
 * one-off jobs (a Setup draft), where there is no chat thread and nothing to
 * stream. 2026-11-22.
 */

export class CompleteError extends Error {}

/** The default connection (providers.ts), or a message saying how to add one. */
export async function defaultConnection(): Promise<LlmProvider> {
  const p = await defaultProvider();
  if (!p) throw new CompleteError("No AI model is connected yet. Add one in the AI model step (Settings - AI models), then try again.");
  return p;
}

export async function completeOnce(
  provider: LlmProvider,
  opts: { system: string; prompt: string; reserve?: number; timeoutMs?: number },
): Promise<{ text: string; model: string }> {
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 5 * 60_000);

  if (provider.kind === "AGENT_CLI") {
    let text = "";
    let model = provider.model || "Claude Code";
    for await (const e of runClaude({
      prompt: opts.prompt,
      system: opts.system,
      sessionId: "",
      resume: false,
      ephemeral: true,
      model: provider.model,
      useApiKey: Boolean(provider.apiKeyEnv),
      // No tools at all: this is writing, not work on the board.
      mcpUrl: null,
      allowedTools: [],
      signal,
    })) {
      if (e.type === "text") text += e.text;
      else if (e.type === "model") model = e.model;
    }
    return { text, model };
  }

  const model = provider.model;
  if (!model) throw new CompleteError(`"${provider.name}" has no model chosen. Pick one in Settings - AI models.`);
  const need = estimateTokens(opts.system + opts.prompt) + (opts.reserve ?? 6000);
  if (need > provider.contextWindow) {
    throw new CompleteError(
      `This needs about ${need.toLocaleString("en-GB")} tokens and "${provider.name}" has a ${provider.contextWindow.toLocaleString("en-GB")}-token window. ` +
        "Use a model with a larger window (a hosted one, or raise the window if the model allows it).",
    );
  }
  let text = "";
  for await (const e of streamChat(
    {
      kind: provider.kind,
      preset: provider.preset,
      baseUrl: provider.baseUrl,
      key: resolveKey(provider),
      contextWindow: provider.contextWindow,
      maxTokens: provider.maxTokens ?? Math.min(16_000, opts.reserve ?? 6000),
      temperature: provider.temperature ?? 0.2,
    },
    { model, system: opts.system, turns: [{ role: "user", content: opts.prompt }], signal },
  )) {
    if (e.type === "text") text += e.text;
  }
  return { text, model };
}
