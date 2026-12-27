import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getLimits, setLimits } from "@/lib/limits";

export const dynamic = "force-dynamic";

/** GET /api/settings/limits - the jobs the importer refuses (lib/limits.ts). */
export async function GET() {
  return NextResponse.json(await getLimits(prisma));
}

const body = z.object({
  noClearance: z.boolean(),
  noDrivingLicence: z.boolean(),
  internationalMinFit: z.number().min(0).max(10).nullable(),
});

/** PUT /api/settings/limits { noClearance, noDrivingLicence, internationalMinFit } */
export async function PUT(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  return NextResponse.json(await setLimits(prisma, parsed.data));
}
