import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { listModels, LlmError } from "@/lib/llm/adapters";
import { PROVIDER_PRESETS, presetOf } from "@/lib/llm/catalog";
import { keyVariableProblem, originOf, resolveKey } from "@/lib/llm/providers";
import { CLAUDE_MODELS, checkClaude } from "@/lib/agents/claude-code";

export const dynamic = "force-dynamic";

const body = z.object({
  /** A saved connection - its stored key is used when no new one is typed. */
  providerId: z.string().optional(),
  preset: z.enum(PROVIDER_PRESETS.map((p) => p.id) as [string, ...string[]]).optional(),
  baseUrl: z.string().trim().url().optional(),
  apiKey: z.string().trim().optional(),
  apiKeyEnv: z.string().trim().optional(),
});

/**
 * Test a connection by listing its models. That proves the address and the key
 * without spending a token, and the list fills the model picker. Works on a
 * saved connection or on the add form before anything is saved.
 */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, note: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const b = parsed.data;
  const saved = b.providerId ? await prisma.llmProvider.findUnique({ where: { id: b.providerId } }) : null;
  if (b.providerId && !saved) return NextResponse.json({ ok: false, note: "Not found" }, { status: 404 });

  const preset = presetOf(b.preset ?? saved?.preset);

  /* An agent CLI has no address or key to prove: the test is whether it is
     installed and signed in, and its "models" are the aliases it accepts. */
  if ((saved?.kind ?? preset.kind) === "AGENT_CLI") {
    const started = Date.now();
    // The add and edit forms send their tick box; a saved connection's own Test sends nothing.
    const check = await checkClaude(Boolean(b.apiKeyEnv ?? saved?.apiKeyEnv));
    if (saved) {
      await prisma.llmProvider.update({
        where: { id: saved.id },
        data: { lastTestAt: new Date(), lastTestOk: check.ok, lastTestNote: check.note },
      });
    }
    return NextResponse.json({ ok: check.ok, note: check.note, models: check.ok ? CLAUDE_MODELS : [], ms: Date.now() - started });
  }

  const envProblem = b.apiKeyEnv ? keyVariableProblem(b.apiKeyEnv) : null;
  if (envProblem) return NextResponse.json({ ok: false, note: envProblem }, { status: 400 });
  // A key stored for one server is never sent to another: changing the address
  // of a saved connection to a different host needs the key typed again.
  const address = b.baseUrl ?? saved?.baseUrl ?? preset.baseUrl;
  const keepsStoredKey = !b.apiKey && !b.apiKeyEnv && saved;
  if (keepsStoredKey && saved.apiKeyEnc && originOf(address) !== originOf(saved.baseUrl)) {
    return NextResponse.json(
      { ok: false, note: "This is a different server from the one the saved key is for - paste the key again to test it." },
      { status: 400 },
    );
  }
  const key =
    b.apiKey ||
    (b.apiKeyEnv ? process.env[b.apiKeyEnv]?.trim() : undefined) ||
    (saved ? resolveKey(saved) : null) ||
    null;

  const started = Date.now();
  let ok = false;
  let note: string;
  let models: { id: string; label?: string }[] = [];
  try {
    if (preset.needsKey && !key) throw new LlmError("No API key yet - paste one, or name the variable in web/.env that holds it.");
    models = await listModels({
      kind: saved?.kind ?? preset.kind,
      preset: preset.id,
      baseUrl: address,
      key,
      contextWindow: saved?.contextWindow ?? preset.contextWindow,
      maxTokens: null,
      temperature: null,
    });
    ok = true;
    note =
      models.length === 0
        ? preset.local
          ? "Connected, but no models are installed or loaded yet."
          : "Connected, but the model list came back empty."
        : `Connected - ${models.length} model${models.length === 1 ? "" : "s"} available.`;
    if (saved?.model && models.length && !models.some((m) => m.id === saved.model)) {
      note += ` The chosen model "${saved.model}" is not in the list.`;
    }
  } catch (err) {
    note = err instanceof Error ? err.message : String(err);
  }

  if (saved) {
    await prisma.llmProvider.update({
      where: { id: saved.id },
      data: { lastTestAt: new Date(), lastTestOk: ok, lastTestNote: note },
    });
  }
  return NextResponse.json({ ok, note, models, ms: Date.now() - started });
}
