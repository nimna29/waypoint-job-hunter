import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { MAX_TARGETS, getCountrySettings, setCountrySettings } from "@/lib/target-countries";
import { isCountryCode } from "@/lib/countries";
import { getHome } from "@/lib/home";

export const dynamic = "force-dynamic";

/** GET /api/settings/countries - the countries searched outside the home country (lib/target-countries.ts). */
export async function GET() {
  return NextResponse.json(await getCountrySettings(prisma));
}

const body = z.object({
  targets: z
    .array(
      z.object({
        code: z
          .string()
          .trim()
          .transform((c) => c.toUpperCase())
          .refine(isCountryCode, "not a country code"),
        it: z.boolean(),
        other: z.boolean(),
      }),
    )
    .max(MAX_TARGETS, `at most ${MAX_TARGETS} countries`),
});

/** PUT /api/settings/countries { targets: [{ code, it, other }] } - in the order the board shows them. */
export async function PUT(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({ error: issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid input" }, { status: 400 });
  }
  const home = await getHome(prisma);
  if (parsed.data.targets.some((t) => t.code === home.country)) {
    return NextResponse.json({ error: "Your home country is searched already." }, { status: 400 });
  }
  const codes = parsed.data.targets.map((t) => t.code);
  if (new Set(codes).size !== codes.length) {
    return NextResponse.json({ error: "A country is on the list twice." }, { status: 400 });
  }
  return NextResponse.json(await setCountrySettings(prisma, parsed.data.targets));
}
