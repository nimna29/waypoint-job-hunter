import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { guardRequest } from "@/lib/request-guard";
import {
  saveUpload,
  isAllowed,
  safeName,
  MAX_UPLOAD_BYTES,
} from "@/lib/uploads";
import { NEEDS_PDF_CHECKS } from "@/lib/constants";
import { AttachmentKind } from "@prisma/client";


/**
 * Never statically analysed. Every route here reads the database, the
 * filesystem or the request body, so there is nothing to prerender - and the
 * attempt is what crashed the dev server with "Jest worker encountered child
 * process exceptions". Next tried to generate static paths for the upload
 * route, which pulls in pdf-parse, and the analysis worker died. The POST
 * itself was returning 201 the whole time; the error came from the build step
 * running alongside it.
 */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  // Outside the middleware (it would cut an upload off at 10 MB), so the same
  // guard runs here.
  const refused = guardRequest(req);
  if (refused) return refused;
  const { id } = await params;

  const job = await prisma.job.findUnique({
    where: { id },
    select: { id: true, linkCheck: true },
  });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  const form = await req.formData();
  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  const kindRaw = String(form.get("kind") ?? "OTHER") || "OTHER";
  // Checked before any file is written: an unknown kind used to fail at the
  // database insert, after the upload was already on disk - a 500 and an orphan.
  if (!(kindRaw in AttachmentKind)) {
    return NextResponse.json({ error: `Unknown file kind "${kindRaw}".` }, { status: 400 });
  }
  const kind = kindRaw as AttachmentKind;

  if (files.length === 0) {
    return NextResponse.json({ error: "No file was uploaded." }, { status: 400 });
  }

  const created = [];
  for (const file of files) {
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `"${file.name}" is larger than 20 MB.` },
        { status: 413 },
      );
    }
    if (!isAllowed(file.type)) {
      return NextResponse.json(
        { error: `"${file.type || "unknown type"}" is not an accepted file type.` },
        { status: 415 },
      );
    }

    const saved = await saveUpload(id, file);
    // Imported here, not at the top: see the note in src/lib/pdf-text.ts.
    const extraction =
      file.type === "application/pdf"
        ? await (await import("@/lib/pdf-text")).extractPdfText(saved.buffer)
        : { text: null as string | null, error: undefined as string | undefined };
    const extractedText = extraction.text;
    if (file.type === "application/pdf" && !extractedText) {
      // Say so rather than storing an empty string and moving on. A PDF that
      // yielded nothing is a job that still cannot be scored.
      console.warn(`No text extracted from ${file.name}: ${extraction.error ?? "unknown reason"}`);
    }

    const attachment = await prisma.attachment.create({
      data: {
        jobId: id,
        kind,
        filename: safeName(file.name),
        path: saved.relativePath,
        mimeType: file.type,
        size: saved.size,
        extractedText,
        // The bytes go in the database too. data/uploads/ is not in git, so the
        // database dump is the only thing standing between a deleted folder and
        // a lost job description.
        data: saved.buffer,
        sha256: createHash("sha256").update(saved.buffer).digest("hex"),
      },
    });

    await prisma.activity.create({
      data: {
        jobId: id,
        type: "ATTACHMENT_ADDED",
        message: `Uploaded ${attachment.filename}`,
        meta: { path: attachment.path },
      },
    });

    // The whole point of the "needs a PDF" badge is that it clears itself once
    // The user has done the thing it asked for. A job-description PDF whose text
    // came out is exactly that.
    if (extractedText && NEEDS_PDF_CHECKS.includes(job.linkCheck)) {
      await prisma.job.update({
        where: { id },
        data: {
          linkCheck: "PDF_ADDED",
          linkCheckNote: `Read from the uploaded PDF "${attachment.filename}"`,
          linkCheckedAt: new Date(),
        },
      });
    }

    created.push(attachment);
  }

  return NextResponse.json({ attachments: created }, { status: 201 });
}
