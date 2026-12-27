import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getHome } from "@/lib/home";
import { planHarvest } from "@/lib/harvest-plan";
import { getCountrySettings } from "@/lib/target-countries";
import { AT_PATTERN, harvestStatus, setInAppTime, setWindowsTask, startHarvest } from "@/lib/harvest-schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/harvest - the last run, whether one is running, and both schedules. */
export async function GET() {
  return NextResponse.json(await harvestStatus());
}

/** POST /api/harvest - Run now. Returns at once; poll GET for progress. */
export async function POST() {
  const [home, countries] = await Promise.all([getHome(prisma), getCountrySettings(prisma)]);
  if (!planHarvest(home, countries.targets).length) {
    return NextResponse.json({ error: "Nothing to search for yet. Add job titles under Settings > Where you search." }, { status: 409 });
  }
  const r = startHarvest();
  if (!r.started) return NextResponse.json({ error: r.reason }, { status: 409 });
  return NextResponse.json({ started: true }, { status: 202 });
}

const time = z.string().regex(AT_PATTERN, "Use a 24-hour time, e.g. 19:00.").nullable();
const body = z.object({ inApp: time.optional(), windowsTask: time.optional() });

/**
 * PUT /api/harvest { inApp: "19:00" | null } - the in-app schedule (per computer).
 * PUT /api/harvest { windowsTask: "19:00" | null } - register, move or remove the Windows task.
 */
export async function PUT(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const b = parsed.data;
  if (b.inApp !== undefined) setInAppTime(b.inApp);
  if (b.windowsTask !== undefined) {
    const r = await setWindowsTask(b.windowsTask);
    if (!r.ok) return NextResponse.json({ error: r.output || "Windows did not accept the task." }, { status: 400 });
  }
  return NextResponse.json(await harvestStatus());
}
