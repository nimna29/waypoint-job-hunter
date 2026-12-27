import { notFound } from "next/navigation";
import { ArrowLeft, Play } from "lucide-react";
import { prisma } from "@/lib/db";
import { Card, buttonClass } from "@/components/ui";
import { ProgressLink } from "@/components/navigation-progress";
import { CardRow, type BrowseCard } from "@/components/practice/card-row";
import { DeckJobLinks, DeckPinButton } from "@/components/practice/deck-actions";
import { jobLabel } from "@/lib/practice/decks";
import { renderMarkdown } from "@/lib/markdown";
import { deckIcon, isTrackSlug, TRACKS, trackSlugOf } from "@/lib/practice/meta";
import { STAGE_META, stageOf, type Stage } from "@/lib/practice/srs";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ track: string; deck: string }> };

export async function generateMetadata({ params }: Props) {
  const { deck } = await params;
  const row = await prisma.practiceDeck.findUnique({
    where: { slug: deck },
    select: { title: true },
  });
  return { title: row ? `${row.title} - Waypoint` : "Practice" };
}

export default async function DeckPage({ params }: Props) {
  const { track: trackSlug, deck: deckSlug } = await params;
  if (!isTrackSlug(trackSlug)) notFound();

  const deck = await prisma.practiceDeck.findUnique({
    where: { slug: deckSlug },
    include: {
      job: { select: { id: true, title: true, company: true } },
      jobLinks: {
        orderBy: { createdAt: "asc" },
        select: { job: { select: { id: true, title: true, company: true } } },
      },
      cards: {
        where: { archived: false },
        orderBy: { order: "asc" },
        include: {
          progress: {
            select: { reps: true, intervalDays: true, dueAt: true, starred: true, streak: true },
          },
        },
      },
    },
  });
  if (!deck) notFound();
  /* A deck reached through the wrong track's URL is a 404 rather than a
     redirect: the two tracks are separate places and a card belongs to one. */
  if (trackSlugOf(deck.track) !== trackSlug) notFound();

  const track = TRACKS[trackSlug];
  const Icon = deckIcon(deck.icon);
  const now = new Date();
  const due = deck.cards.filter((c) => !c.progress || c.progress.dueAt <= now).length;
  const stages = deck.cards.reduce(
    (acc, c) => {
      acc[stageOf(c.progress)]++;
      return acc;
    },
    { new: 0, learning: 0, known: 0, learned: 0 } as Record<Stage, number>,
  );

  const browse: BrowseCard[] = deck.cards.map((c) => ({
    id: c.id,
    kind: c.kind,
    prompt: c.prompt,
    context: c.context,
    answer: c.answer,
    variants: c.variants,
    keyPoints: c.keyPoints,
    pitfalls: c.pitfalls,
    notes: c.notes,
    progress: c.progress
      ? {
          reps: c.progress.reps,
          intervalDays: c.progress.intervalDays,
          starred: c.progress.starred,
          streak: c.progress.streak,
        }
      : null,
  }));

  const sessionBase = `/practice/${trackSlug}/session?deck=${deck.slug}`;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <ProgressLink
        href={`/practice/${trackSlug}`}
        className="inline-flex items-center gap-1.5 text-xs text-fg-subtle hover:text-fg"
      >
        <ArrowLeft size={13} /> {track.label}
      </ProgressLink>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
            <Icon size={18} />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-fg">{deck.title}</h1>
            <p className="mt-0.5 text-sm text-fg-subtle">{deck.blurb}</p>
            {/* The job it was written for, the jobs it is linked to, and the
                button to link it to another - the deck shows on each one's page. */}
            <div className="mt-2">
              <DeckJobLinks
                deckId={deck.id}
                ownJob={deck.job ? { id: deck.job.id, label: jobLabel(deck.job) } : null}
                linked={deck.jobLinks.map(({ job }) => ({ id: job.id, label: jobLabel(job) }))}
              />
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <DeckPinButton deckId={deck.id} pinned={deck.pinnedAt !== null} withLabel />
          <ProgressLink href={`${sessionBase}&scope=all`} className={buttonClass("secondary", "lg")}>
            All {deck.cards.length}
          </ProgressLink>
          <ProgressLink
            href={`${sessionBase}&scope=${due > 0 ? "due" : "all"}`}
            className={buttonClass("primary", "lg")}
          >
            <Play size={14} /> {due > 0 ? `Practise ${due} due` : "Practise"}
          </ProgressLink>
        </div>
      </header>

      {/* Progress across the deck, in words rather than only a bar. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-fg-faint">
        {(["learned", "known", "learning", "new"] as Stage[]).map(
          (stage) =>
            stages[stage] > 0 && (
              <span key={stage} className="inline-flex items-center gap-1.5">
                <span className={cn("h-1.5 w-1.5 rounded-full", STAGE_META[stage].dot)} />
                {stages[stage]} {STAGE_META[stage].label.toLowerCase()}
              </span>
            ),
        )}
      </div>

      {deck.teaching && (
        <Card className="p-5">
          <div
            className="prose-jd max-w-none"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(deck.teaching) }}
          />
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
          <h2 className="text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
            The cards
          </h2>
          <span className="text-2xs text-fg-faint">
            Click one to read it. Star the ones you want to come back to.
          </span>
        </div>
        <ul>
          {browse.map((card) => (
            <CardRow key={card.id} card={card} />
          ))}
        </ul>
      </Card>
    </div>
  );
}
