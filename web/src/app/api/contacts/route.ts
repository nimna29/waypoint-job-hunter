import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

const STAGES = [
  "TO_CONTACT", "REQUEST_SENT", "CONNECTED", "MESSAGED", "REPLIED",
  "CALL_BOOKED", "REFERRED", "NO_REPLY", "CLOSED",
] as const;
const KINDS = [
  "ALUMNI", "HIRING_MANAGER", "ENGINEER", "INTERNAL_RECRUITER", "AGENCY",
  "FRIEND", "EVENT", "COMPANY", "OTHER",
] as const;
const CHANNELS = ["LINKEDIN", "EMAIL", "PHONE", "IN_PERSON", "REFERRAL", "OTHER"] as const;

function pickEnum<T extends readonly string[]>(list: T, v: unknown, fallback: T[number]) {
  const s = String(v ?? "").toUpperCase();
  return (list as readonly string[]).includes(s) ? (s as T[number]) : fallback;
}

const text = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s.length ? s : null;
};

/** A URL field the user typed. Bare domains are common, so http is assumed. */
function url(v: unknown) {
  const s = text(v);
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+/.test(s)) return `https://${s}`;
  return s;
}

const date = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** The people list, filtered - used by the "link a contact" picker on a job. */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();

  const where: Prisma.ContactWhereInput = { archived: false };
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { company: { contains: q, mode: "insensitive" } },
      { role: { contains: q, mode: "insensitive" } },
    ];
  }

  const contacts = await prisma.contact.findMany({
    where,
    select: { id: true, name: true, role: true, company: true, stage: true, kind: true },
    orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
    take: 50,
  });

  return NextResponse.json({ contacts });
}

/**
 * Add a person.
 *
 * The name is the only requirement, exactly as the title is the only
 * requirement for a job: they add somebody the moment they hear of them, and
 * fills the rest in while they research them. A form that demanded a company
 * and a profile URL up front would simply not get used at the moment it is
 * useful, which is mid-conversation.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();

    const name = String(body.name ?? "").trim();
    if (!name) {
      return NextResponse.json({ error: "A name is required." }, { status: 400 });
    }

    const kind = pickEnum(KINDS, body.kind, "OTHER");
    // A company card is its own employer, so the company search finds it too.
    const company = String(body.company ?? "").trim() || (kind === "COMPANY" ? name : "");

    const contact = await prisma.contact.create({
      data: {
        name,
        role: text(body.role),
        company,
        location: text(body.location),
        kind,
        channel: pickEnum(CHANNELS, body.channel, "LINKEDIN"),
        stage: pickEnum(STAGES, body.stage, "TO_CONTACT"),
        profileUrl: url(body.profileUrl),
        email: text(body.email),
        phone: text(body.phone),
        companyUrl: url(body.companyUrl),
        companyLinkedin: url(body.companyLinkedin),
        nextFollowUpAt: date(body.nextFollowUpAt),
        lastContactedAt: date(body.lastContactedAt),
        tags: Array.isArray(body.tags)
          ? body.tags.map((t: unknown) => String(t).trim()).filter(Boolean)
          : [],
      },
    });

    // Linking the job that prompted the contact, in the same action that
    // created them - the two facts arrive together and should be stored together.
    const jobId = text(body.jobId);
    if (jobId) {
      const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true } });
      if (job) {
        await prisma.contactJob.create({
          data: { contactId: contact.id, jobId: job.id, note: text(body.jobNote) },
        });
      }
    }

    return NextResponse.json({ contact });
  } catch (err) {
    console.error("POST /api/contacts", err);
    return NextResponse.json({ error: "Could not save this contact." }, { status: 500 });
  }
}
