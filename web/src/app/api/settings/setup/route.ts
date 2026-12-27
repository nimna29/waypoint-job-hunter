import { NextResponse } from "next/server";
import { z } from "zod";
import { setSetupState, setupStatus } from "@/lib/setup";
import { OPTIONAL_STEPS } from "@/lib/setup-shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/settings/setup - every Setup step and whether it is done.
 * PUT /api/settings/setup { dismissed?, confirm?, welcomed? } - hide (or show) the
 * dashboard's setup banner, or confirm an optional step as it is ("keep the
 * default backup folder", "no AI model for now").
 */

export async function GET() {
  return NextResponse.json(await setupStatus());
}

const Body = z.object({
  dismissed: z.boolean().optional(),
  /** The first-run screen has been finished or skipped. */
  welcomed: z.boolean().optional(),
  confirm: z.enum(OPTIONAL_STEPS).optional(),
});

export async function PUT(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  await setSetupState(parsed.data);
  return NextResponse.json(await setupStatus());
}
