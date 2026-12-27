import fs from "fs/promises";
import path from "path";
import { createHash } from "crypto";
import type { AttachmentKind, PrismaClient } from "@prisma/client";
import { REPO_ROOT, UPLOAD_ROOT } from "./uploads";

/**
 * Register a generated document (a tailored CV, a cover letter) against a job
 * so it can be downloaded from the app.
 *
 * The user does not want to go hunting through `applications/<slug>/` for the file
 * they are about to upload to an application form. Anything the build scripts
 * produce therefore lands in the same place as an uploaded file: bytes in the
 * database, a convenience copy under `data/uploads/<jobId>/`, and a row that
 * the dashboard and the job page can link to.
 *
 * The bytes go in the database because `data/uploads/` is not in git and only
 * the database is backed up - the same rule that applies to uploaded PDFs.
 */
export async function registerArtifact(
  prisma: PrismaClient,
  opts: {
    jobId: string;
    kind: AttachmentKind;
    filename: string;
    data: Buffer;
    mimeType?: string;
  },
) {
  const { jobId, kind, filename, data } = opts;
  const mimeType =
    opts.mimeType ??
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true } });
  if (!job) throw new Error(`No job ${jobId} - cannot attach ${filename}.`);

  const dir = path.join(UPLOAD_ROOT, jobId);
  await fs.mkdir(dir, { recursive: true });
  const abs = path.join(dir, filename);
  await fs.writeFile(abs, data);
  const relativePath = path.relative(REPO_ROOT, abs).split(path.sep).join("/");

  /* Rebuilding a CV five times must not leave five rows on the job. Same job,
     same kind, same filename means the same document. A file the user uploaded
     by hand has a different name and is left alone.

     A rebuild UPDATES the existing row rather than deleting it and creating a
     new one - fixed 2026-11-01. Delete-and-create gave the file a new id, so a
     job page or dashboard already open in their browser kept pointing at the old
     id and the CV button returned a 404 ("cv is not downloading"). The id is
     the download link, so it must survive a rebuild. */
  const superseded = await prisma.attachment.findMany({
    where: { jobId, kind, filename },
    select: { id: true },
    orderBy: { createdAt: "desc" },
  });
  const [keep, ...extra] = superseded;
  if (extra.length) {
    await prisma.attachment.deleteMany({ where: { id: { in: extra.map((a) => a.id) } } });
  }

  const fields = {
    path: relativePath,
    mimeType,
    size: data.length,
    // Prisma's Bytes maps to Uint8Array<ArrayBuffer>; a plain `Buffer` is
    // Buffer<ArrayBufferLike>, which is wider and will not assign.
    data: new Uint8Array(data),
    sha256: createHash("sha256").update(data).digest("hex"),
    // The "newest build of its kind" picker in job-docs.ts sorts on this.
    createdAt: new Date(),
  };

  let attachment;
  if (keep) {
    // The old score was measured on the old bytes. cv:build rescores straight
    // after this call; anything else shows "not scored" rather than a stale number.
    await prisma.atsScore.deleteMany({ where: { attachmentId: keep.id } });
    attachment = await prisma.attachment.update({ where: { id: keep.id }, data: fields });
  } else {
    attachment = await prisma.attachment.create({ data: { jobId, kind, filename, ...fields } });
  }

  await prisma.activity.create({
    data: {
      jobId,
      type: "DOCUMENT_GENERATED",
      message: `${superseded.length ? "Rebuilt" : "Generated"} ${filename}`,
      meta: { path: relativePath, kind },
    },
  });

  return { attachment, replaced: superseded.length > 0, relativePath };
}
