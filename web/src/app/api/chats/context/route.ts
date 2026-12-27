import { NextResponse } from "next/server";
import { z } from "zod";
import { CONTEXT_BLOCKS } from "@/lib/llm/catalog";
import { buildSystemPrompt } from "@/lib/llm/context";

export const dynamic = "force-dynamic";

const body = z.object({
  jobId: z.string().nullable().optional(),
  context: z.array(z.enum(CONTEXT_BLOCKS.map((b) => b.id) as [string, ...string[]])),
});

/**
 * How big the context would be, before a chat exists - so the token counts on
 * the context switches are right from the first look, not after the first send.
 */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { blocks, tokens } = await buildSystemPrompt({
    context: parsed.data.context,
    jobId: parsed.data.jobId ?? null,
  });
  return NextResponse.json({ blocks, tokens });
}
