import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { tiptapToText } from "@/lib/utils";
import { STATUS_META, APPLIED_STATUSES } from "@/lib/constants";
import { removeUploads } from "@/lib/uploads";
import type { Prisma, Status } from "@prisma/client";


export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const job = await prisma.job.findUnique({
    where: { id },
    include: {
      /* Metadata only - `data` is the file's bytes and would be serialised into
         this JSON as an array of 140,000 numbers per PDF. */
      attachments: {
        select: {
          id: true,
          kind: true,
          filename: true,
          mimeType: true,
          size: true,
          sha256: true,
          createdAt: true,
        },
      },
      documents: true,
      activities: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ job });
}

/**
 * Partial update. Handles the three things the UI changes inline:
 * status, notes (TipTap JSON), and the description / assorted fields.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  const body = await req.json();

  const current = await prisma.job.findUnique({ where: { id } });
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const data: Prisma.JobUpdateInput = {};
  const activities: Prisma.ActivityCreateWithoutJobInput[] = [];

  if (body.status && body.status !== current.status) {
    const next = body.status as Status;
    data.status = next;
    /* Stamped on the first move into ANY applied status, so a job moved
       straight to Interview still counts on the "Applied in" tile. */
    if (APPLIED_STATUSES.includes(next) && !current.appliedAt) data.appliedAt = new Date();
    activities.push({
      type: "STATUS_CHANGED",
      message: `${STATUS_META[current.status].label} → ${STATUS_META[next].label}`,
      meta: { from: current.status, to: next },
    });
  }

  if (body.notesJson !== undefined) {
    data.notesJson = body.notesJson;
    data.notesText = tiptapToText(body.notesJson);
    // Notes are autosaved; only log a timeline entry once per 10 minutes of editing.
    const recent = await prisma.activity.findFirst({
      where: {
        jobId: id,
        type: "NOTE_EDITED",
        createdAt: { gte: new Date(Date.now() - 10 * 60_000) },
      },
    });
    if (!recent) activities.push({ type: "NOTE_EDITED", message: "Notes updated" });
  }

  if (body.description !== undefined) {
    data.description = body.description;
    activities.push({ type: "FIELD_UPDATED", message: "Job description updated" });
  }

  const simpleFields = [
    "title", "company", "location", "applyUrl", "companyUrl", "salaryRaw",
    "seniority", "contactName", "contactEmail", "summary",
  ] as const;
  for (const f of simpleFields) {
    if (body[f] !== undefined && body[f] !== current[f]) {
      (data as Record<string, unknown>)[f] = body[f];
      activities.push({ type: "FIELD_UPDATED", message: `${f} updated` });
    }
  }

  const enumFields = [
    "workMode", "employmentType", "category", "bucket", "visaSponsorship",
    "experienceLevel", "drivingLicence", "linkCheck",
  ] as const;
  for (const f of enumFields) {
    if (body[f] !== undefined && body[f] !== current[f]) {
      (data as Record<string, unknown>)[f] = body[f];
      activities.push({ type: "FIELD_UPDATED", message: `${f} updated` });
    }
  }

  // A link check always travels with its note and its timestamp, so the badge
  // on the board can say WHY a page could not be read, not just that it failed.
  if (body.linkCheck !== undefined) {
    data.linkCheckNote = body.linkCheckNote ? String(body.linkCheckNote) : null;
    data.linkCheckedAt = new Date();
  }

  /* Moving a job to the other side of the search. Logged in words, because
     "track updated" would not tell them a month later which way it went. */
  if (body.track !== undefined && body.track !== current.track) {
    if (body.track !== "IT" && body.track !== "OTHER") {
      return NextResponse.json({ error: "track must be IT or OTHER" }, { status: 400 });
    }
    data.track = body.track;
    activities.push({
      type: "FIELD_UPDATED",
      message: body.track === "OTHER" ? "Moved to Other jobs" : "Moved to IT",
    });
  }

  if (body.pinned !== undefined) data.pinned = Boolean(body.pinned);

  /*
   * Assignments. Three separate things arrive here and each one is logged, so
   * the timeline says when a task was set and when it went back - which is the
   * question they will actually ask a month later.
   *
   * Un-ticking clears the date fields: an assignment that was never really
   * there should not leave a due date behind to colour a badge red.
   */
  if (body.hasAssignment !== undefined) {
    const next = Boolean(body.hasAssignment);
    if (next !== current.hasAssignment) {
      data.hasAssignment = next;
      if (!next) {
        data.assignmentDueAt = null;
        data.assignmentDoneAt = null;
        data.assignmentNote = null;
      }
      activities.push({
        type: "FIELD_UPDATED",
        message: next ? "Assignment to do" : "Assignment removed",
      });
    }
  }

  if (body.assignmentNote !== undefined) {
    data.assignmentNote = body.assignmentNote ? String(body.assignmentNote) : null;
  }

  if (body.assignmentDueAt !== undefined) {
    data.assignmentDueAt = body.assignmentDueAt ? new Date(body.assignmentDueAt) : null;
  }

  /* `true` means "submitted now"; `false` reopens it. A date is taken as given,
     so a task handed in yesterday can be recorded with the right day. */
  if (body.assignmentDone !== undefined) {
    const done = body.assignmentDone;
    const next = done === true ? new Date() : done ? new Date(done) : null;
    data.assignmentDoneAt = next;
    activities.push({
      type: "FIELD_UPDATED",
      message: next ? "Assignment submitted" : "Assignment reopened",
    });
  }
  if (body.requiresSecurityClearance !== undefined) {
    data.requiresSecurityClearance = Boolean(body.requiresSecurityClearance);
  }

  for (const f of ["deadlineAt", "closingAt", "appliedAt"] as const) {
    if (body[f] !== undefined) {
      (data as Record<string, unknown>)[f] = body[f] ? new Date(body[f]) : null;
    }
  }

  if (Array.isArray(body.tags)) data.tags = body.tags;

  const job = await prisma.job.update({
    where: { id },
    data: { ...data, activities: activities.length ? { create: activities } : undefined },
  });

  return NextResponse.json({ job });
}

/**
 * Permanent delete, called from the confirmation dialog in the UI.
 *
 * Prisma cascades the attachment ROWS, but the uploaded files live in the repo
 * under data/uploads/<jobId>/, so they have to be removed here too - otherwise
 * deleting a job leaves its PDFs behind for good.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;

  const job = await prisma.job.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      company: true,
      _count: { select: { attachments: true, documents: true } },
    },
  });
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.job.delete({ where: { id } });

  const filesRemoved = await removeUploads(id);

  return NextResponse.json({
    ok: true,
    deleted: {
      id: job.id,
      title: job.title,
      company: job.company,
      attachments: job._count.attachments,
      documents: job._count.documents,
      filesRemoved,
    },
  });
}
