import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Attach a job, a person or a certificate to a dossier, or detach one.
 *
 * One route for all three because the three links behave identically: an
 * optional one-line note on why, upserted so a double-click is not an error,
 * and deleting the link never touches the record at the other end.
 */
type Kind = "job" | "contact" | "cert";
const KINDS: Kind[] = ["job", "contact", "cert"];

function kindOf(v: unknown): Kind | null {
  const s = String(v ?? "").toLowerCase();
  return (KINDS as string[]).includes(s) ? (s as Kind) : null;
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await req.json();

  const kind = kindOf(body.kind);
  const targetId = String(body.targetId ?? "").trim();
  if (!kind || !targetId) {
    return NextResponse.json({ error: "Say what to link: kind and targetId." }, { status: 400 });
  }
  const note = String(body.note ?? "").trim() || null;

  const research = await prisma.research.findUnique({ where: { id }, select: { id: true } });
  if (!research) return NextResponse.json({ error: "Research not found" }, { status: 404 });

  try {
    if (kind === "job") {
      await prisma.researchJob.upsert({
        where: { researchId_jobId: { researchId: id, jobId: targetId } },
        create: { researchId: id, jobId: targetId, note },
        update: note ? { note } : {},
      });
    } else if (kind === "contact") {
      await prisma.researchContact.upsert({
        where: { researchId_contactId: { researchId: id, contactId: targetId } },
        create: { researchId: id, contactId: targetId, note },
        update: note ? { note } : {},
      });
    } else {
      await prisma.researchCert.upsert({
        where: { researchId_certificationId: { researchId: id, certificationId: targetId } },
        create: { researchId: id, certificationId: targetId, note },
        update: note ? { note } : {},
      });
    }
  } catch {
    // A foreign-key failure: the job, person or certificate does not exist.
    return NextResponse.json({ error: `That ${kind} was not found.` }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const kind = kindOf(searchParams.get("kind"));
  const targetId = searchParams.get("targetId")?.trim();
  if (!kind || !targetId) return NextResponse.json({ error: "Which link?" }, { status: 400 });

  if (kind === "job") {
    await prisma.researchJob
      .delete({ where: { researchId_jobId: { researchId: id, jobId: targetId } } })
      .catch(() => null);
  } else if (kind === "contact") {
    await prisma.researchContact
      .delete({ where: { researchId_contactId: { researchId: id, contactId: targetId } } })
      .catch(() => null);
  } else {
    await prisma.researchCert
      .delete({
        where: { researchId_certificationId: { researchId: id, certificationId: targetId } },
      })
      .catch(() => null);
  }

  return NextResponse.json({ ok: true });
}
