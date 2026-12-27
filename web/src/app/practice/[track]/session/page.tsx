import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { EmptyState } from "@/components/ui";
import { ProgressLink } from "@/components/navigation-progress";
import { buttonClass } from "@/components/ui";
import { PracticeRunner, type RunnerCard } from "@/components/practice/runner";
import { isTrackSlug, TRACKS } from "@/lib/practice/meta";
import { jobCardsWhere } from "@/lib/practice/decks";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ track: string }>;
  searchParams: Promise<{ scope?: string; deck?: string; job?: string; limit?: string }>;
};

/**
 * Builds the queue and hands it to the runner.
 *
 * The whole session is loaded up front rather than fetched card by card: a
 * rehearsal is a fast loop and a spinner between every card would break the
 * rhythm, and 25 cards of text is a few kilobytes.
 */
export default async function SessionPage({ params, searchParams }: Props) {
  const { track: slug } = await params;
  if (!isTrackSlug(slug)) notFound();
  const track = TRACKS[slug];
  const { scope = "due", deck: deckSlug, job: jobId, limit } = await searchParams;

  const deck = deckSlug
    ? await prisma.practiceDeck.findUnique({ where: { slug: deckSlug }, select: { id: true, title: true, slug: true } })
    : null;
  if (deckSlug && !deck) notFound();

  /* ?job=<id>: every card for one job - in a deck written for it or linked
     to it (see lib/practice/decks.ts). Both tracks, because a job's prep can
     borrow an English deck too. */
  const job = jobId
    ? await prisma.job.findUnique({ where: { id: jobId }, select: { id: true, title: true, company: true } })
    : null;
  if (jobId && !job) notFound();

  const where: Prisma.PracticeCardWhereInput = {
    archived: false,
    ...(job ? { AND: [jobCardsWhere(job.id)] } : { deck: { track: track.enum } }),
    ...(deck ? { deckId: deck.id } : {}),
    ...(scope === "due"
      ? { OR: [{ progress: null }, { progress: { dueAt: { lte: new Date() } } }] }
      : {}),
    ...(scope === "starred" ? { progress: { starred: true } } : {}),
    ...(scope === "new" ? { progress: null } : {}),
  };

  const take = Math.min(60, Math.max(1, Number(limit) || 25));

  const cards = await prisma.practiceCard.findMany({
    where,
    take,
    /* Due cards first by how overdue they are, so the ones closest to being
       forgotten come back first. Within a deck, the authored order is kept -
       the teaching cards are written to be met in sequence. */
    orderBy:
      scope === "due"
        ? [{ progress: { dueAt: "asc" } }, { deckId: "asc" }, { order: "asc" }]
        : [{ deck: { order: "asc" } }, { order: "asc" }],
    include: {
      deck: { select: { title: true, slug: true } },
      progress: {
        select: { reps: true, lapses: true, ease: true, intervalDays: true, streak: true },
      },
    },
  });

  const backHref = job
    ? `/jobs/${job.id}`
    : deck
      ? `/practice/${slug}/${deck.slug}`
      : `/practice/${slug}`;
  const title = job
    ? `${job.company || job.title} - interview prep`
    : deck
      ? deck.title
      : track.label;

  if (cards.length === 0) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          message={scope === "due" ? "Nothing is due right now" : "No cards match this selection"}
          hint={
            scope === "due"
              ? "Everything in this track has been rehearsed recently. You can still go through them all - practising early costs nothing except that it teaches you less per minute."
              : "Try a different scope, or seed the content files."
          }
          action={
            <div className="flex gap-2">
              <ProgressLink href={backHref} className={buttonClass("secondary")}>
                Back
              </ProgressLink>
              <ProgressLink
                href={`/practice/${slug}/session?scope=all${deck ? `&deck=${deck.slug}` : ""}${job ? `&job=${job.id}` : ""}`}
                className={buttonClass("primary")}
              >
                Go through them all anyway
              </ProgressLink>
            </div>
          }
        />
      </div>
    );
  }

  const runnerCards: RunnerCard[] = cards.map((c) => ({
    id: c.id,
    kind: c.kind,
    prompt: c.prompt,
    context: c.context,
    answer: c.answer,
    variants: c.variants,
    keyPoints: c.keyPoints,
    pitfalls: c.pitfalls,
    notes: c.notes,
    seconds: c.seconds,
    deckTitle: c.deck.title,
    progress: c.progress
      ? {
          reps: c.progress.reps,
          lapses: c.progress.lapses,
          ease: c.progress.ease,
          intervalDays: c.progress.intervalDays,
          streak: c.progress.streak,
        }
      : null,
  }));

  return <PracticeRunner cards={runnerCards} title={title} backHref={backHref} />;
}
