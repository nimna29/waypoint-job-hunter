import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { syncAdverts, unreadFiles } from "@/lib/advert-sync";
import { harvestRunning } from "@/lib/harvest-schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/adverts/sync - is a search running, and how many of its files are not in the list yet. */
export async function GET() {
  return NextResponse.json({ running: harvestRunning(), unread: await unreadFiles(prisma) });
}

/** POST /api/adverts/sync - read those files in (lib/advert-sync.ts). */
export async function POST() {
  const r = await syncAdverts();
  return NextResponse.json(r, { status: r.ok ? 200 : 500 });
}
