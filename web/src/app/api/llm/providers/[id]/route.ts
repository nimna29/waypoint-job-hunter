import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/llm/secret";
import { providerInput, toPublic } from "@/lib/llm/providers";
import { AGENT_KEY_ENV } from "@/lib/agents/exec";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Edit a connection. A blank key keeps the stored one; `clearKey` removes it. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = providerInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const b = parsed.data;
  const current = await prisma.llmProvider.findUnique({ where: { id }, select: { kind: true } });
  if (!current) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const data: Prisma.LlmProviderUpdateInput = {};
  if (b.name !== undefined) data.name = b.name;
  if (b.baseUrl !== undefined) data.baseUrl = b.baseUrl;
  if (b.model !== undefined) data.model = b.model;
  if (b.contextWindow !== undefined) data.contextWindow = b.contextWindow;
  if (b.maxTokens !== undefined) data.maxTokens = b.maxTokens;
  if (b.temperature !== undefined) data.temperature = b.temperature;
  if (b.apiKeyEnv !== undefined) data.apiKeyEnv = current.kind === "AGENT_CLI" && b.apiKeyEnv ? AGENT_KEY_ENV : b.apiKeyEnv;
  if (b.enabled !== undefined) data.enabled = b.enabled;
  if (b.clearKey) data.apiKeyEnc = null;
  else if (b.apiKey) data.apiKeyEnc = encryptSecret(b.apiKey);
  // A changed address or key makes the last test result meaningless.
  if (b.baseUrl !== undefined || b.apiKey || b.clearKey || b.apiKeyEnv !== undefined) {
    data.lastTestOk = null;
    data.lastTestNote = null;
    data.lastTestAt = null;
  }

  if (b.isDefault === true) {
    await prisma.llmProvider.updateMany({ where: { id: { not: id } }, data: { isDefault: false } });
    data.isDefault = true;
  }

  const row = await prisma.llmProvider.update({ where: { id }, data });
  return NextResponse.json({ provider: toPublic(row) });
}

/**
 * Remove a connection. Chats that used it keep every message; they just need
 * another model picked before the next one.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const row = await prisma.llmProvider.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.llmProvider.delete({ where: { id } });
  if (row.isDefault) {
    const next = await prisma.llmProvider.findFirst({ where: { enabled: true }, orderBy: { createdAt: "asc" } });
    if (next) await prisma.llmProvider.update({ where: { id: next.id }, data: { isDefault: true } });
  }
  return NextResponse.json({ ok: true });
}
