import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { tiptapToText } from "@/lib/utils";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const STAGES = [
  "TO_CONTACT", "REQUEST_SENT", "CONNECTED", "MESSAGED", "REPLIED",
  "CALL_BOOKED", "REFERRED", "NO_REPLY", "CLOSED",
] as const;
const KINDS = [
  "ALUMNI", "HIRING_MANAGER", "ENGINEER", "INTERNAL_RECRUITER", "AGENCY",
  "FRIEND", "EVENT", "COMPANY", "OTHER",
] as const;
const CHANNELS = ["LINKEDIN", "EMAIL", "PHONE", "IN_PERSON", "REFERRAL", "OTHER"] as const;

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
  const contact = await prisma.contact.findUnique({
    where: { id },
    include: { jobs: { include: { job: true } } },
  });
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ contact });
}

/**
 * Partial update - the notes autosave, the stage popover, the dates, the fields.
 *
 * `logContact` is the one thing here that is not a plain field write. Pressing
 * "Sent a message today" has to do four things at once (stamp the date, count
 * the message, set the first-contact date if this was the first, and schedule
 * the next nudge), and asking them to do those four by hand every time is how a
 * cadence stops being followed after a fortnight.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await req.json();

  const current = await prisma.contact.findUnique({ where: { id } });
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const data: Prisma.ContactUpdateInput = {};

  if (body.notesJson !== undefined) {
    data.notesJson = body.notesJson;
    data.notesText = tiptapToText(body.notesJson);
  }

  for (const f of ["name", "role", "location", "email", "phone"] as const) {
    if (body[f] !== undefined) (data as Record<string, unknown>)[f] = text(body[f]);
  }
  // Company is a plain string with a default of "", not a nullable one.
  if (body.company !== undefined) data.company = String(body.company ?? "").trim();

  for (const f of ["profileUrl", "companyUrl", "companyLinkedin"] as const) {
    if (body[f] !== undefined) (data as Record<string, unknown>)[f] = url(body[f]);
  }

  if (body.stage !== undefined && (STAGES as readonly string[]).includes(body.stage)) {
    data.stage = body.stage;
  }
  if (body.kind !== undefined && (KINDS as readonly string[]).includes(body.kind)) {
    data.kind = body.kind;
  }
  if (body.channel !== undefined && (CHANNELS as readonly string[]).includes(body.channel)) {
    data.channel = body.channel;
  }

  if (body.pinned !== undefined) data.pinned = Boolean(body.pinned);
  if (body.archived !== undefined) data.archived = Boolean(body.archived);
  if (Array.isArray(body.tags)) {
    data.tags = body.tags.map((t: unknown) => String(t).trim()).filter(Boolean);
  }

  for (const f of ["nextFollowUpAt", "lastContactedAt", "firstContactedAt"] as const) {
    if (body[f] !== undefined) {
      const s = String(body[f] ?? "").trim();
      const d = s ? new Date(s) : null;
      (data as Record<string, unknown>)[f] = d && !Number.isNaN(d.getTime()) ? d : null;
    }
  }

  if (body.messagesSent !== undefined) {
    data.messagesSent = Math.max(0, Number(body.messagesSent) || 0);
  }

  /* "I have just spoken to them." One press, everything that follows from it. */
  if (body.logContact) {
    const when = body.logContact === true ? new Date() : new Date(String(body.logContact));
    const at = Number.isNaN(when.getTime()) ? new Date() : when;
    data.lastContactedAt = at;
    if (!current.firstContactedAt) data.firstContactedAt = at;
    data.messagesSent = current.messagesSent + 1;
    if (body.nextFollowUpAt === undefined) {
      // The middle of the playbook's 4-7 day cadence.
      const next = new Date(at);
      next.setDate(next.getDate() + 5);
      data.nextFollowUpAt = next;
    }
  }

  const contact = await prisma.contact.update({ where: { id }, data });
  return NextResponse.json({ contact });
}

/**
 * Permanent delete. The join rows to jobs cascade; the jobs themselves do not
 * move, because a job found through somebody is still a job after the thread
 * with them is deleted.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;

  const contact = await prisma.contact.findUnique({
    where: { id },
    select: { id: true, name: true, company: true, _count: { select: { jobs: true } } },
  });
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.contact.delete({ where: { id } });

  return NextResponse.json({
    ok: true,
    deleted: { id: contact.id, name: contact.name, jobs: contact._count.jobs },
  });
}
