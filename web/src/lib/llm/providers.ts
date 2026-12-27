import type { LlmProvider } from "@prisma/client";
import { prisma } from "@/lib/db";
import { z } from "zod";
import { PROVIDER_PRESETS, presetOf, type PublicProvider } from "./catalog";
import { decryptSecret } from "./secret";

/**
 * The server half of a provider: resolving its key, and the shape the browser
 * is allowed to see. Nothing outside this file and adapters.ts ever holds a
 * decrypted key.
 */

/**
 * Which environment variables a connection may name as its key. The value is
 * sent to the connection's address as a bearer token, so this must never be
 * an arbitrary variable: before the 2026-11-21 security review any name was
 * accepted, and DATABASE_URL or LLM_SECRET_KEY could have been sent anywhere.
 * Only names that say they are a key or a token, and never the app's own.
 */
const NEVER_SEND = new Set(["LLM_SECRET_KEY", "DATABASE_URL"]);
export function keyVariableProblem(name: string): string | null {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) return "Use the variable's name in capitals, e.g. OPENAI_API_KEY.";
  if (NEVER_SEND.has(name)) return `${name} is the app's own secret, not an API key.`;
  if (!/_(KEY|TOKEN)$/.test(name)) return "The variable's name must end in _KEY or _TOKEN, e.g. OPENAI_API_KEY.";
  return null;
}

/** The key a request should carry, or null for a server that needs none. */
export function resolveKey(p: Pick<LlmProvider, "apiKeyEnv" | "apiKeyEnc">): string | null {
  if (p.apiKeyEnv && !keyVariableProblem(p.apiKeyEnv)) {
    const v = process.env[p.apiKeyEnv]?.trim();
    if (v) return v;
  }
  return decryptSecret(p.apiKeyEnc);
}

/** "https://api.openai.com/v1" -> "https://api.openai.com"; null if not a URL. */
export function originOf(url: string | null | undefined): string | null {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}

export function toPublic(p: LlmProvider): PublicProvider {
  const key = resolveKey(p);
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    preset: p.preset,
    baseUrl: p.baseUrl,
    hasKey: Boolean(key),
    keyHint: key ? `…${key.slice(-4)}` : null,
    apiKeyEnv: p.apiKeyEnv,
    keyUnreadable: Boolean(p.apiKeyEnc) && !decryptSecret(p.apiKeyEnc),
    model: p.model,
    contextWindow: p.contextWindow,
    maxTokens: p.maxTokens,
    temperature: p.temperature,
    isDefault: p.isDefault,
    enabled: p.enabled,
    local: presetOf(p.preset).local || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/i.test(p.baseUrl),
    lastTestAt: p.lastTestAt?.toISOString() ?? null,
    lastTestOk: p.lastTestOk,
    lastTestNote: p.lastTestNote,
  };
}

export async function listProviders(): Promise<PublicProvider[]> {
  const rows = await prisma.llmProvider.findMany({
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  return rows.map(toPublic);
}

/** The default provider, or the first enabled one. */
export async function defaultProvider() {
  return (
    (await prisma.llmProvider.findFirst({ where: { isDefault: true, enabled: true } })) ??
    (await prisma.llmProvider.findFirst({ where: { enabled: true }, orderBy: { createdAt: "asc" } }))
  );
}

/* ------------------------------------------------------------------ input */

const optionalText = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((s) => (s === undefined ? undefined : s || null));

/** One schema for add and edit. Absent means "leave it alone" on an edit. */
export const providerInput = z.object({
  preset: z.enum(PROVIDER_PRESETS.map((p) => p.id) as [string, ...string[]]).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  baseUrl: z.string().trim().url().max(300).optional(),
  /** Blank on an edit keeps the stored key. */
  apiKey: z.string().trim().max(500).optional(),
  clearKey: z.boolean().optional(),
  apiKeyEnv: optionalText.superRefine((v, ctx) => {
    const problem = v == null ? null : keyVariableProblem(v);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  }),
  model: z.string().trim().max(200).optional(),
  contextWindow: z.coerce.number().int().min(1024).max(10_000_000).optional(),
  maxTokens: z.coerce.number().int().min(16).max(1_000_000).nullable().optional(),
  temperature: z.coerce.number().min(0).max(2).nullable().optional(),
  isDefault: z.boolean().optional(),
  enabled: z.boolean().optional(),
});
export type ProviderInput = z.infer<typeof providerInput>;
