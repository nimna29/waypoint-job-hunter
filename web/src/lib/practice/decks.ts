/**
 * Which practice decks and cards belong to a job. One rule, here and nowhere
 * else, so the job page, the session runner and practice:link cannot disagree.
 *
 * A deck belongs to a job when it was written for it (`PracticeDeck.jobId`, by
 * practice:add) or when it was linked to it by hand (`PracticeDeckJob`, added
 * 2026-11-10: "when linking to the job post, not individual cards, the main one
 * need to be link"). A card belongs to a job when its deck does, or when it was
 * itself written for that job (`PracticeCard.jobId`).
 */
import type { Prisma } from "@prisma/client";

export function jobDecksWhere(jobId: string): Prisma.PracticeDeckWhereInput {
  return { OR: [{ jobId }, { jobLinks: { some: { jobId } } }] };
}

export function jobCardsWhere(jobId: string): Prisma.PracticeCardWhereInput {
  return { archived: false, OR: [{ jobId }, { deck: jobDecksWhere(jobId) }] };
}

/** "Title - Company", the label a linked job is shown with. */
export function jobLabel(job: { title: string; company: string | null }): string {
  return job.company ? `${job.title} - ${job.company}` : job.title;
}

/**
 * Pinned decks first, the most recently pinned at the top, then the rest in
 * the order they arrived in.
 */
export function pinnedDecksFirst<T extends { pinnedAt: Date | null }>(decks: T[]): T[] {
  const pinned = decks
    .filter((d) => d.pinnedAt)
    .sort((a, b) => b.pinnedAt!.getTime() - a.pinnedAt!.getTime());
  return [...pinned, ...decks.filter((d) => !d.pinnedAt)];
}
