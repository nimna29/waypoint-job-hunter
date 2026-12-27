import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getProfile, setProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

/** GET /api/settings/profile - the name and headline shown in the header. */
export async function GET() {
  return NextResponse.json(await getProfile(prisma));
}

const body = z.object({
  name: z.string().max(120),
  headline: z.string().max(160),
});

/** PUT /api/settings/profile { name, headline } */
export async function PUT(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  return NextResponse.json(await setProfile(prisma, parsed.data));
}
