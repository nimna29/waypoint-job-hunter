import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";
import { fitBand } from "./constants";
import { fitDimensionsFor } from "./track";

/**
 * Writing a rubric score onto a job, from the AI chat (/api/jobs/<id>/score)
 * or from an agent through the MCP server's score_job tool. One module, so
 * both keep the same honesty rule.
 *
 * The total is recomputed from the six dimensions with this side's weights,
 * and the lower of that and the model's own figure is kept. A cap from a hard
 * gate only ever lowers a score, so the lower number is the honest one, and a
 * model that adds up wrongly cannot inflate a job.
 */

/** Rule 8: plain hyphens only, whatever the model wrote. */
const plain = (s: string) => s.replace(/[–—]/g, "-").trim();
const text = z.string().transform(plain);
const list = z.array(z.string()).default([]).transform((a) => a.map(plain).filter(Boolean));
const dim = z.object({ score: z.coerce.number().min(0).max(10), note: z.string().default("").transform(plain) });

/** The rubric's Step 4 output (.claude/skills/job-fit-scoring/SKILL.md, or the built-in rubric). */
export const scoreJsonSchema = z.object({
  fitScore: z.coerce.number().min(0).max(10),
  fitVerdict: z.string().optional(),
  fitBreakdown: z.object({ role: dim, stack: dim, seniority: dim, eligibility: dim, value: dim, winprob: dim }),
  fitRationale: text.optional(),
  strengths: list,
  gaps: list,
  redFlags: list,
  keywordsToMirror: list,
  requiresSecurityClearance: z.boolean().optional(),
  visaSponsorship: z.enum(["AVAILABLE", "NOT_AVAILABLE", "UNKNOWN"]).optional(),
  drivingLicence: z.enum(["NOT_MENTIONED", "DESIRABLE", "REQUIRED"]).optional(),
});

export type ScoreJson = z.infer<typeof scoreJsonSchema>;

export type ApplyScoreResult =
  | { ok: false; error: string }
  | { ok: true; fitScore: number; verdict: string; weighted: number; modelScore: number };

export async function applyScore(
  db: PrismaClient,
  jobId: string,
  s: ScoreJson,
  opts: { via: "chat" | "agent"; model?: string },
): Promise<ApplyScoreResult> {
  const job = await db.job.findUnique({
    where: { id: jobId },
    select: { id: true, track: true, category: true, description: true, fitScore: true },
  });
  if (!job) return { ok: false, error: "Job not found" };

  /* Other work on Jobs Abroad is weighted as Other work (track.ts scoreSide). */
  const weighted = fitDimensionsFor(job.track, job.category).reduce(
    (sum, d) => sum + d.weight * s.fitBreakdown[d.key as keyof typeof s.fitBreakdown].score,
    0,
  );
  const fitScore = Math.round(Math.min(s.fitScore, weighted) * 10) / 10;
  const verdict = fitBand(fitScore).label;

  await db.job.update({
    where: { id: jobId },
    data: {
      fitScore,
      fitVerdict: verdict,
      fitBreakdown: s.fitBreakdown as unknown as Prisma.InputJsonObject,
      fitRationale: s.fitRationale ?? null,
      strengths: s.strengths,
      gaps: s.gaps,
      redFlags: s.redFlags,
      keywordsToMirror: s.keywordsToMirror,
      provisional: !job.description?.trim(),
      scoredAt: new Date(),
      ...(s.requiresSecurityClearance !== undefined ? { requiresSecurityClearance: s.requiresSecurityClearance } : {}),
      ...(s.visaSponsorship ? { visaSponsorship: s.visaSponsorship } : {}),
      ...(s.drivingLicence ? { drivingLicence: s.drivingLicence } : {}),
    },
  });
  await db.activity.create({
    data: {
      jobId,
      type: "SCORED",
      message:
        `Scored ${fitScore.toFixed(1)} (${verdict}) ${opts.via === "chat" ? "in the AI chat" : "by an agent"}` +
        (opts.model ? (opts.via === "chat" ? ` by ${opts.model}` : ` (${opts.model})`) : "") +
        (job.fitScore != null ? `, replacing ${job.fitScore.toFixed(1)}` : ""),
      meta: { source: opts.via, model: opts.model, modelScore: s.fitScore, weighted: Math.round(weighted * 100) / 100 },
    },
  });

  return { ok: true, fitScore, verdict, weighted: Math.round(weighted * 10) / 10, modelScore: s.fitScore };
}
