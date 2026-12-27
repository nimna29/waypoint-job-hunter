/**
 * Wiring between the ATS engine and the database.
 *
 * Kept separate from score.ts so the engine stays a pure function - text in,
 * report out - and can be unit tested or run against a file on disk with no
 * database at all.
 */

import type { PrismaClient } from "@prisma/client";
import { extractAnyDocument } from "./docx-text";
import { scoreCv, type AtsReport } from "./score";

/** Filenames that are review copies, not the document that gets sent. */
export const isHighlightedCopy = (name: string) => /_HIGHLIGHTED\./i.test(name);

/**
 * Everything the advert says, from every source we hold.
 *
 * The description field alone is often the marketing blurb. The real
 * requirements frequently arrive as an uploaded role profile or a saved page,
 * so those are folded in - that is where "Essential: experience using an ITSM
 * platform" actually lives.
 */
export async function jobTextFor(
  prisma: PrismaClient,
  jobId: string,
): Promise<{ text: string; sources: string[] }> {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: {
      description: true,
      summary: true,
      attachments: {
        select: { id: true, filename: true, kind: true, extractedText: true, data: true },
      },
    },
  });
  if (!job) throw new Error(`no job ${jobId}`);

  const parts: string[] = [];
  const sources: string[] = [];

  if (job.description?.trim()) {
    parts.push(job.description);
    sources.push("job description");
  } else if (job.summary?.trim()) {
    parts.push(job.summary);
    sources.push("summary");
  }

  for (const a of job.attachments) {
    if (a.kind === "TAILORED_CV" || a.kind === "COVER_LETTER") continue;

    let text = a.extractedText?.trim() ?? "";

    /* Extract on demand. The upload path only ever handled PDFs, so an uploaded
       role profile in .docx arrived with no text at all and its requirements
       were invisible to both the scorer and to Claude. Backfill it here and
       write it back, so it is only ever done once. */
    if (!text && a.data) {
      try {
        const got = await extractAnyDocument(a.filename, Buffer.from(a.data));
        text = got.text.trim();
        if (text) {
          await prisma.attachment.update({
            where: { id: a.id },
            data: { extractedText: text },
          });
        }
      } catch {
        /* An unreadable attachment is not a reason to fail the whole score. */
      }
    }

    if (text) {
      parts.push(text);
      sources.push(a.filename);
    }
  }

  return { text: parts.join("\n\n"), sources };
}

export type ScoredCv = {
  attachmentId: string;
  filename: string;
  report: AtsReport;
};

/**
 * Score one CV attachment against its job and persist the result.
 * Re-scoring the same attachment updates the row rather than piling up history:
 * the interesting comparison is before and after a tailoring pass, and that is
 * what the chat report is for.
 */
export async function scoreAttachment(
  prisma: PrismaClient,
  attachmentId: string,
  opts?: { jobText?: string; jobTitle?: string; company?: string },
): Promise<ScoredCv> {
  const att = await prisma.attachment.findUnique({
    where: { id: attachmentId },
    select: {
      id: true,
      jobId: true,
      filename: true,
      data: true,
      job: { select: { title: true, company: true } },
    },
  });
  if (!att) throw new Error(`no attachment ${attachmentId}`);
  if (!att.data) throw new Error(`attachment ${att.filename} has no stored bytes`);

  const doc = await extractAnyDocument(att.filename, Buffer.from(att.data));
  const jobText = opts?.jobText ?? (await jobTextFor(prisma, att.jobId)).text;
  const jobTitle = opts?.jobTitle ?? att.job.title;
  const company = opts?.company ?? att.job.company;

  if (!jobText.trim()) {
    throw new Error(
      "the job has no description and no readable attachment - nothing to score against",
    );
  }

  const report = scoreCv({
    cvText: doc.text,
    cvHeaderFooterText: doc.headerFooterText,
    signals: doc.signals,
    jobTitle,
    jobText,
    company,
  });

  await prisma.atsScore.upsert({
    where: { attachmentId: att.id },
    create: {
      jobId: att.jobId,
      attachmentId: att.id,
      filename: att.filename,
      score: report.score,
      band: report.band,
      report: report as unknown as object,
    },
    update: {
      filename: att.filename,
      score: report.score,
      band: report.band,
      report: report as unknown as object,
    },
  });

  return { attachmentId: att.id, filename: att.filename, report };
}

/**
 * Score every CV held against a job. Legacy highlighted review copies - built
 * before `--highlight` was removed on 2026-09-03 - are skipped: they are
 * identical in wording to the clean copy, so scoring both doubles the noise.
 */
export async function scoreJobCvs(prisma: PrismaClient, jobId: string): Promise<ScoredCv[]> {
  const [{ text: jobText }, job, cvs] = await Promise.all([
    jobTextFor(prisma, jobId),
    prisma.job.findUnique({ where: { id: jobId }, select: { title: true, company: true } }),
    prisma.attachment.findMany({
      where: { jobId, kind: "TAILORED_CV" },
      select: { id: true, filename: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  if (!job) throw new Error(`no job ${jobId}`);

  const out: ScoredCv[] = [];
  for (const cv of cvs) {
    if (isHighlightedCopy(cv.filename)) continue;
    out.push(
      await scoreAttachment(prisma, cv.id, {
        jobText,
        jobTitle: job.title,
        company: job.company,
      }),
    );
  }
  return out;
}
