import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { harvestView } from "@/lib/harvest-schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/harvest/progress - each job board of the search running now, or of the last one. */
export async function GET() {
  return NextResponse.json(await harvestView(prisma));
}
