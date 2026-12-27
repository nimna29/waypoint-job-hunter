import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

const KINDS = ["COMPANY", "INTERVIEW", "EVENT", "TOPIC"] as const;
const STATUSES = ["TO_DO", "RESEARCHING", "READY", "DONE"] as const;

function pickEnum<T extends readonly string[]>(list: T, v: unknown, fallback: T[number]) {
  const s = String(v ?? "").toUpperCase();
  return (list as readonly string[]).includes(s) ? (s as T[number]) : fallback;
}

const text = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s.length ? s : null;
};

/** A URL field they typed. Bare domains are common, so https is assumed. */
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

/** The dossiers, filtered - used by the "link research" picker on a job, contact or cert. */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();

  const where: Prisma.ResearchWhereInput = { archived: false };
  if (q) {
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { company: { contains: q, mode: "insensitive" } },
    ];
  }

  const research = await prisma.research.findMany({
    where,
    select: { id: true, title: true, company: true, kind: true, status: true },
    orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
    take: 50,
  });

  return NextResponse.json({ research });
}

/**
 * Start a dossier. The title is the only requirement - the research follows in
 * the notes. When it is opened from a job, a contact or a certificate, that
 * record arrives already linked, because the two facts arrive together.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();

    const title = String(body.title ?? "").trim();
    if (!title) {
      return NextResponse.json({ error: "A title is required." }, { status: 400 });
    }

    const kind = pickEnum(KINDS, body.kind, "COMPANY");
    // A company dossier is about its own employer, so the company search finds it.
    const company = String(body.company ?? "").trim() || (kind === "COMPANY" ? title : "");

    const research = await prisma.research.create({
      data: {
        title,
        company,
        kind,
        status: pickEnum(STATUSES, body.status, "TO_DO"),
        summary: text(body.summary),
        location: text(body.location),
        websiteUrl: url(body.websiteUrl),
        careersUrl: url(body.careersUrl),
        linkedinUrl: url(body.linkedinUrl),
        readyBy: date(body.readyBy),
        tags: Array.isArray(body.tags)
          ? body.tags.map((t: unknown) => String(t).trim()).filter(Boolean)
          : [],
      },
    });

    const jobId = text(body.jobId);
    const contactId = text(body.contactId);
    const certificationId = text(body.certificationId);
    if (jobId) {
      await prisma.researchJob
        .create({ data: { researchId: research.id, jobId } })
        .catch(() => null);
    }
    if (contactId) {
      await prisma.researchContact
        .create({ data: { researchId: research.id, contactId } })
        .catch(() => null);
    }
    if (certificationId) {
      await prisma.researchCert
        .create({ data: { researchId: research.id, certificationId } })
        .catch(() => null);
    }

    return NextResponse.json({ research });
  } catch (err) {
    console.error("POST /api/research", err);
    return NextResponse.json({ error: "Could not save this research." }, { status: 500 });
  }
}
