import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { tiptapToText } from "@/lib/utils";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const KINDS = ["COMPANY", "INTERVIEW", "EVENT", "TOPIC"] as const;
const STATUSES = ["TO_DO", "RESEARCHING", "READY", "DONE"] as const;

const text = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s.length ? s : null;
};

function url(v: unknown) {
  const s = text(v);
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+/.test(s)) return `https://${s}`;
  return s;
}

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const research = await prisma.research.findUnique({
    where: { id },
    include: {
      jobs: { include: { job: true } },
      contacts: { include: { contact: true } },
      certs: { include: { certification: true } },
    },
  });
  if (!research) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ research });
}

/** Partial update - the notes autosave, the status popover, the details form. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await req.json();

  const current = await prisma.research.findUnique({ where: { id }, select: { id: true } });
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const data: Prisma.ResearchUpdateInput = {};

  if (body.notesJson !== undefined) {
    data.notesJson = body.notesJson;
    data.notesText = tiptapToText(body.notesJson);
  }

  if (body.title !== undefined) {
    const t = String(body.title ?? "").trim();
    if (t) data.title = t;
  }
  // Company is a plain string with a default of "", not a nullable one.
  if (body.company !== undefined) data.company = String(body.company ?? "").trim();

  for (const f of ["summary", "location"] as const) {
    if (body[f] !== undefined) data[f] = text(body[f]);
  }
  for (const f of ["websiteUrl", "careersUrl", "linkedinUrl"] as const) {
    if (body[f] !== undefined) data[f] = url(body[f]);
  }

  if (body.kind !== undefined && (KINDS as readonly string[]).includes(body.kind)) {
    data.kind = body.kind;
  }
  if (body.status !== undefined && (STATUSES as readonly string[]).includes(body.status)) {
    data.status = body.status;
  }

  if (body.readyBy !== undefined) {
    const s = String(body.readyBy ?? "").trim();
    const d = s ? new Date(s) : null;
    data.readyBy = d && !Number.isNaN(d.getTime()) ? d : null;
  }

  if (body.pinned !== undefined) data.pinned = Boolean(body.pinned);
  if (body.archived !== undefined) data.archived = Boolean(body.archived);
  if (Array.isArray(body.tags)) {
    data.tags = body.tags.map((t: unknown) => String(t).trim()).filter(Boolean);
  } else if (typeof body.tags === "string") {
    data.tags = body.tags.split(",").map((t: string) => t.trim()).filter(Boolean);
  }

  const research = await prisma.research.update({ where: { id }, data });
  return NextResponse.json({ research });
}

/**
 * Permanent delete. The links cascade; the jobs, people and certificates they
 * pointed at do not move.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const research = await prisma.research.findUnique({ where: { id }, select: { id: true, title: true } });
  if (!research) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.research.delete({ where: { id } });
  return NextResponse.json({ ok: true, deleted: research });
}
