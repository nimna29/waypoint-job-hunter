import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { presetOf } from "@/lib/llm/catalog";
import { encryptSecret } from "@/lib/llm/secret";
import { listProviders, providerInput, toPublic } from "@/lib/llm/providers";
import { AGENT_KEY_ENV, agentCliDisabled } from "@/lib/agents/exec";

export const dynamic = "force-dynamic";

/** Every connection, as the browser may see it - never a key. */
export async function GET() {
  return NextResponse.json({ providers: await listProviders() });
}

/** Add a connection from a preset. The first one becomes the default. */
export async function POST(req: Request) {
  const parsed = providerInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const b = parsed.data;
  const preset = presetOf(b.preset);
  if (preset.agent && agentCliDisabled()) {
    return NextResponse.json({ error: "Agents cannot be started in this install (the Docker version has no agent CLI)." }, { status: 400 });
  }

  const count = await prisma.llmProvider.count();
  const makeDefault = count === 0 || b.isDefault === true;
  if (makeDefault) await prisma.llmProvider.updateMany({ data: { isDefault: false } });

  const row = await prisma.llmProvider.create({
    data: {
      name: b.name ?? preset.label,
      kind: preset.kind,
      preset: preset.id,
      // An agent CLI has neither: it is found on PATH and uses its own sign-in,
      // or the user's ANTHROPIC_API_KEY if they tick that (lib/agents/exec.ts).
      baseUrl: preset.agent ? "" : (b.baseUrl ?? preset.baseUrl),
      apiKeyEnc: b.apiKey && !preset.agent ? encryptSecret(b.apiKey) : null,
      apiKeyEnv: preset.agent ? (b.apiKeyEnv ? AGENT_KEY_ENV : null) : (b.apiKeyEnv ?? null),
      model: b.model ?? preset.model,
      contextWindow: b.contextWindow ?? preset.contextWindow,
      maxTokens: b.maxTokens ?? null,
      temperature: b.temperature ?? null,
      isDefault: makeDefault,
      enabled: b.enabled ?? true,
    },
  });
  return NextResponse.json({ provider: toPublic(row) }, { status: 201 });
}
