import { NextResponse } from "next/server";
import { z } from "zod";
import { buildCvFromChat } from "@/lib/cv/ai-build";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const body = z.object({
  profile: z.string().trim().min(1).max(4000),
  base: z.string().trim().max(20).nullable().optional(),
  model: z.string().trim().max(200).nullable().optional(),
});

/**
 * Build a tailored Word CV from a PROFILE paragraph the AI chat wrote
 * (2026-11-09). Runs `cv:build` on their base recipe with the paragraph
 * swapped in, so the result is attached to the job, ATS-scored and in the
 * vault exactly as a Claude Code build would be. Takes up to a minute -
 * Word measures the page count.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const result = await buildCvFromChat({ jobId: id, ...parsed.data });
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
