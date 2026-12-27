import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { addAdvert, fullAdvert, setHidden } from "@/lib/adverts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/adverts?key= - one collected advert in full (lib/adverts.ts). */
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get("key") ?? "";
  const a = await fullAdvert(prisma, key);
  if (!a) return NextResponse.json({ error: "That advert is not in the collection any more." }, { status: 404 });
  return NextResponse.json({ text: a.text, complete: a.complete, closing: a.row.closingAt, salary: a.row.salaryRaw, link: a.link });
}

const body = z.object({
  key: z.string().min(1).max(3000),
  action: z.enum(["add", "hide", "show"]),
  side: z.enum(["IT", "OTHER"]).optional(),
});

/** POST /api/adverts { key, action } - put it on the board, hide it, or bring it back. */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { key, action, side } = parsed.data;
  if (action === "add") {
    const r = await addAdvert(prisma, key, { side });
    return r.ok ? NextResponse.json(r, { status: r.created ? 201 : 200 }) : NextResponse.json({ error: r.error }, { status: r.status });
  }
  const ok = await setHidden(prisma, key, action === "hide");
  return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: "That advert is not in the collection any more." }, { status: 404 });
}
