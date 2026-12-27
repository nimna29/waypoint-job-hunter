import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { isCountryCode } from "@/lib/countries";
import { MAX_PLACES, MAX_TITLES, getHome, setHome } from "@/lib/home";

export const dynamic = "force-dynamic";

/** GET /api/settings/search - where the user searches, and for what (lib/home.ts). */
export async function GET() {
  return NextResponse.json(await getHome(prisma));
}

const name = z.string().trim().max(60, "keep each name under 60 characters");
const titles = z.array(name).max(MAX_TITLES, `at most ${MAX_TITLES} job titles`);
const body = z.object({
  country: z.string().trim().transform((c) => c.toUpperCase()).refine(isCountryCode, "choose a country"),
  area: name,
  areaPlaces: z.array(name).max(MAX_PLACES, `at most ${MAX_PLACES} places`),
  town: name,
  distanceKm: z.number().int().min(1).max(200),
  itTitles: titles,
  otherTitles: titles,
  level: z.enum(["entry", "any"]),
  partTime: z.boolean(),
  sponsorship: z.boolean(),
});

/**
 * PUT /api/settings/search - save them all. Answers { home, moved }: how many jobs
 * changed table because the country or the area changed.
 */
export async function PUT(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  return NextResponse.json(await setHome(prisma, parsed.data));
}
