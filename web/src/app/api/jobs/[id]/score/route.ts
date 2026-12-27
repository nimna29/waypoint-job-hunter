import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { applyScore, scoreJsonSchema } from "@/lib/job-score";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const body = z.object({ score: scoreJsonSchema, model: z.string().max(200).optional() });

/**
 * Write a score from the AI chat onto the job - what Claude Code does with an
 * import, done from the app. The rule that keeps it honest (the lower of the
 * model's figure and its weighted dimensions) is in lib/job-score.ts, shared
 * with the MCP server's score_job tool.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: `The score JSON is not in the rubric's shape (${issue?.path.join(".") || "root"}: ${issue?.message}).` },
      { status: 400 },
    );
  }
  const result = await applyScore(prisma, id, parsed.data.score, { via: "chat", model: parsed.data.model });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 404 });
  const { ok: _ok, ...rest } = result;
  return NextResponse.json(rest);
}
