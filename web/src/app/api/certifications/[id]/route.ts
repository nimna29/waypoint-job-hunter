import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { tiptapToText } from "@/lib/utils";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const STATUSES = [
  "SHORTLIST", "PLANNED", "STUDYING", "BOOKED", "PASSED", "HELD", "DROPPED",
] as const;
const PHASES = ["NOW", "NEXT", "LATER", "FUTURE"] as const;

const date = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

const money = (v: unknown) => {
  if (v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const certification = await prisma.certification.findUnique({ where: { id } });
  if (!certification) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ certification });
}

/**
 * Partial update - the notes autosave, the status popover, the dates, the money.
 *
 * Only their half of the row is writable here. The catalogue half belongs to
 * content/certifications/*.json and is rewritten by `cert:seed`, so letting the
 * UI edit it would produce a change that silently disappears on the next seed.
 * The demand counters are equally read-only: they are measured, not decided.
 *
 * `passedAt` is stamped automatically when the status becomes PASSED, because
 * a date field they have to remember to fill is a date field that stays empty,
 * and this one ends up on the CV.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await req.json();

  const current = await prisma.certification.findUnique({ where: { id } });
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const data: Prisma.CertificationUpdateInput = {};

  if (body.notesJson !== undefined) {
    data.notesJson = body.notesJson;
    data.notesText = tiptapToText(body.notesJson);
  }

  if (body.status !== undefined && (STATUSES as readonly string[]).includes(body.status)) {
    data.status = body.status;
    if (body.status === "PASSED" && !current.passedAt) data.passedAt = new Date();
    /* Moving off PASSED clears the date rather than leaving a pass behind on a
       certificate they have gone back to studying. */
    if (body.status !== "PASSED" && body.status !== "HELD" && current.passedAt && body.passedAt === undefined) {
      data.passedAt = null;
    }
  }

  if (body.phase !== undefined && (PHASES as readonly string[]).includes(body.phase)) {
    data.phase = body.phase;
  }

  for (const f of ["targetDate", "bookedFor", "passedAt"] as const) {
    if (body[f] !== undefined) (data as Record<string, unknown>)[f] = date(body[f]);
  }

  if (body.costPaidGbp !== undefined) data.costPaidGbp = money(body.costPaidGbp);
  if (body.hoursDone !== undefined) data.hoursDone = Math.max(0, Number(body.hoursDone) || 0);
  if (body.pinned !== undefined) data.pinned = Boolean(body.pinned);
  if (body.archived !== undefined) data.archived = Boolean(body.archived);
  if (Array.isArray(body.tags)) {
    data.tags = body.tags.map((t: unknown) => String(t).trim()).filter(Boolean);
  }

  const certification = await prisma.certification.update({ where: { id }, data });
  return NextResponse.json({ certification });
}

/**
 * Delete - and it only ever makes sense for one they added by hand.
 *
 * A certificate that came from a content file would reappear at the next
 * `cert:seed`, so deleting one is a confusing no-op with their notes destroyed on
 * the way. Those are archived instead, and the UI offers that.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;

  const cert = await prisma.certification.findUnique({
    where: { id },
    select: { id: true, name: true, fromFile: true, notesText: true },
  });
  if (!cert) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (cert.fromFile) {
    await prisma.certification.update({ where: { id }, data: { archived: true } });
    return NextResponse.json({ ok: true, archived: true, name: cert.name });
  }

  await prisma.certification.delete({ where: { id } });
  return NextResponse.json({ ok: true, deleted: { id: cert.id, name: cert.name } });
}
