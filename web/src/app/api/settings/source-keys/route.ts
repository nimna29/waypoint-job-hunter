import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getHome } from "@/lib/home";
import { KEY_SOURCES } from "@/lib/source-key-info";
import { addSourceKey, checkSourceKey, checkSourceKeyById, makeDefaultKey, removeSourceKey, sourceKeyStatus } from "@/lib/source-keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/settings/source-keys - which job source keys are set. Never the keys themselves. */
export async function GET() {
  return NextResponse.json({ status: await sourceKeyStatus(prisma) });
}

const source = z.enum(KEY_SOURCES as [string, ...string[]]).transform((s) => s as (typeof KEY_SOURCES)[number]);
// Printable characters only: a key travels in a URL and a header.
const key = z.string().trim().regex(/^[\x21-\x7e]{4,200}$/, "That does not look like a key.");
const added = z.object({
  source,
  name: z.string().trim().max(40, "Keep the name under 40 characters.").optional(),
  values: z.object({ ADZUNA_APP_ID: key.optional(), ADZUNA_APP_KEY: key.optional(), REED_API_KEY: key.optional(), BRAVE_API_KEY: key.optional() }),
});
const change = z.object({ source, id: z.string().min(1).max(60), action: z.enum(["default", "test", "remove"]) });

const problem = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** POST - add a key, then try it once. */
export async function POST(req: Request) {
  const parsed = added.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return problem(parsed.error.issues[0]?.message ?? "Invalid input");
  const r = await addSourceKey(prisma, parsed.data.source, parsed.data);
  if (!r.ok) return problem(r.error);
  const check = await checkSourceKey(prisma, parsed.data.source, r.key, (await getHome(prisma)).country);
  return NextResponse.json({ status: await sourceKeyStatus(prisma), check });
}

/** PATCH - make a key the default, test it, or remove it. */
export async function PATCH(req: Request) {
  const parsed = change.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return problem(parsed.error.issues[0]?.message ?? "Invalid input");
  const { source, id, action } = parsed.data;
  const check = action === "test" ? await checkSourceKeyById(prisma, source, id, (await getHome(prisma)).country) : null;
  const done = action === "test" ? check !== null : action === "default" ? await makeDefaultKey(prisma, source, id) : await removeSourceKey(prisma, source, id);
  if (!done) return problem("That key is no longer here. Reload the page.", 404);
  return NextResponse.json({ status: await sourceKeyStatus(prisma), check });
}
