import { notFound } from "next/navigation";
import { Pin, Play, Star } from "lucide-react";
import { prisma } from "@/lib/db";
import { Card, EmptyState, Stat } from "@/components/ui";
import { ProgressLink } from "@/components/navigation-progress";
import { cn } from "@/lib/utils";
import { deckIcon, isTrackSlug, TRACKS } from "@/lib/practice/meta";
import { DeckPinButton } from "@/components/practice/deck-actions";
import { pinnedDecksFirst } from "@/lib/practice/decks";
import { STAGE_META, stageOf, type Stage } from "@/lib/practice/srs";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ track: string }> };

export async function generateMetadata({ params }: Props) {
  const { track } = await params;
  if (!isTrackSlug(track)) return {};
  return { title: `${TRACKS[track].label} - Waypoint` };
}

export default async function TrackPage({ params }: Props) {
  const { track: slug } = await params;
  if (!isTrackSlug(slug)) notFound();
  const track = TRACKS[slug];

  const decks = await prisma.practiceDeck.findMany({
    where: { track: track.enum },
    orderBy: [{ order: "asc" }, { title: "asc" }],
    include: {
      job: { select: { id: true, title: true, company: true } },
      jobLinks: {
        orderBy: { createdAt: "asc" },
        select: { job: { select: { title: true, company: true } } },
      },
      cards: {
        where: { archived: false },
        select: {
          id: true,
          progress: { select: { reps: true, intervalDays: true, dueAt: true, starred: true } },
        },
      },
    },
  });

  const now = new Date();
  const rows = pinnedDecksFirst(decks)
    .map((deck) => {
      const stages = { new: 0, learning: 0, known: 0, learned: 0 } as Record<Stage, number>;
      let due = 0;
      for (const card of deck.cards) {
        stages[stageOf(card.progress)]++;
        if (!card.progress || card.progress.dueAt <= now) due++;
      }
      return { deck, total: deck.cards.length, due, stages };
    })
    .filter((r) => r.total > 0);

  const total = rows.reduce((n, r) => n + r.total, 0);
  const due = rows.reduce((n, r) => n + r.due, 0);
  const learned = rows.reduce((n, r) => n + r.stages.learned, 0);
  const started = total - rows.reduce((n, r) => n + r.stages.new, 0);
  const starred = decks.reduce(
    (n, d) => n + d.cards.filter((c) => c.progress?.starred).length,
    0,
  );

  const sessionHref = `/practice/${slug}/session`;

  /* Pinned decks sit in their own group at the top - the deck for the
     interview coming up (2026-11-10). Everything else keeps its order. */
  const pinnedRows = rows.filter((r) => r.deck.pinnedAt);
  const otherRows = rows.filter((r) => !r.deck.pinnedAt);

  const tile = ({ deck, total: deckTotal, due: deckDue, stages }: (typeof rows)[number]) => {
    const Icon = deckIcon(deck.icon);
    const pct = (n: number) => `${(n / deckTotal) * 100}%`;
    const pinned = deck.pinnedAt !== null;
    const forJobs = [
      ...(deck.job ? [deck.job.company || deck.job.title] : []),
      ...deck.jobLinks.map(({ job }) => job.company || job.title),
    ];
    return (
      <div key={deck.id} className="relative">
        <ProgressLink href={`/practice/${slug}/${deck.slug}`} className="group block h-full">
          <Card
            className={cn(
              "h-full p-4 transition hover:border-line-2 hover:bg-surface-2",
              pinned && "border-amber-300/30",
            )}
          >
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-control bg-white/5 text-fg-subtle group-hover:text-accent">
                <Icon size={15} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2 pr-8">
                  <h2 className="truncate text-[15px] font-medium text-fg">{deck.title}</h2>
                  {deckDue > 0 && (
                    <span className="ml-auto shrink-0 rounded-chip bg-accent/15 px-1.5 py-0.5 text-2xs font-semibold tabular-nums text-accent-soft">
                      {deckDue} due
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs text-fg-subtle">{deck.blurb}</p>
                {deck.job && (
                  <p className="mt-1 truncate text-2xs text-fg-faint">
                    For {deck.job.title} at {deck.job.company}
                  </p>
                )}
                {deck.jobLinks.length > 0 && (
                  <p className="mt-1 truncate text-2xs text-fg-faint" title={forJobs.join(", ")}>
                    Linked to {deck.jobLinks.map(({ job }) => job.company || job.title).join(", ")}
                  </p>
                )}

                {/* Where the deck stands: not started, learning, getting there, learned. */}
                <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-white/5">
                  {(["learned", "known", "learning"] as Stage[]).map(
                    (stage) =>
                      stages[stage] > 0 && (
                        <div
                          key={stage}
                          className={cn("h-full", STAGE_META[stage].bar)}
                          style={{ width: pct(stages[stage]) }}
                          title={`${stages[stage]} ${STAGE_META[stage].label.toLowerCase()}`}
                        />
                      ),
                  )}
                </div>
                <p className="mt-1.5 text-2xs tabular-nums text-fg-faint">
                  {deckTotal} cards
                  {stages.learned > 0 && ` · ${stages.learned} learned`}
                  {stages.new === deckTotal && " · not started"}
                </p>
              </div>
            </div>
          </Card>
        </ProgressLink>
        {/* Outside the link: a button inside an anchor is invalid HTML. */}
        <DeckPinButton deckId={deck.id} pinned={pinned} className="absolute right-2.5 top-2.5" />
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-fg">{track.heading}</h1>
          <p className="mt-1 max-w-2xl text-sm text-fg-subtle">{track.blurb}</p>
        </div>
        <div className="flex items-center gap-2">
          {starred > 0 && (
            <ProgressLink
              href={`${sessionHref}?scope=starred`}
              className="inline-flex h-9 items-center gap-2 rounded-control bg-surface-2 px-3.5 text-base font-medium text-fg-muted ring-1 ring-inset ring-line transition hover:bg-surface-3 hover:text-fg"
            >
              <Star size={14} className="text-amber-300" /> Starred ({starred})
            </ProgressLink>
          )}
          <ProgressLink
            href={due > 0 ? `${sessionHref}?scope=due` : `${sessionHref}?scope=all`}
            className="inline-flex h-9 items-center gap-2 rounded-control bg-accent px-3.5 text-base font-semibold text-[#06121f] shadow-sm shadow-accent/20 transition hover:bg-accent-soft"
          >
            <Play size={14} />
            {due > 0 ? `Practise ${due} due` : "Start a session"}
          </ProgressLink>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat
          label="Due now"
          value={due}
          hint={due === 0 ? "nothing waiting" : "ready to rehearse"}
          accent={due > 0 ? "text-accent" : undefined}
        />
        <Stat label="Started" value={`${started}/${total}`} hint="cards you have practised" />
        <Stat
          label="Learned"
          value={learned}
          hint="survived a three-week gap"
          accent={learned > 0 ? "text-emerald-300" : undefined}
        />
        <Stat label="Decks" value={rows.length} hint={`${total} cards in total`} />
      </div>

      {rows.length === 0 ? (
        <EmptyState
          message="No cards yet"
          hint="Run npm run practice:seed in web/ to load the content files."
        />
      ) : (
        <div className="space-y-5">
          {pinnedRows.length > 0 && (
            <section>
              <h2 className="mb-2 inline-flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                <Pin size={11} className="fill-amber-300 text-amber-300" aria-hidden /> Pinned
              </h2>
              <div className="grid gap-3 md:grid-cols-2">{pinnedRows.map(tile)}</div>
            </section>
          )}
          {otherRows.length > 0 && (
            <section>
              {pinnedRows.length > 0 && (
                <h2 className="mb-2 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                  All decks
                </h2>
              )}
              <div className="grid gap-3 md:grid-cols-2">{otherRows.map(tile)}</div>
            </section>
          )}
        </div>
      )}

      <Card className="p-4">
        <h2 className="text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
          How to use this
        </h2>
        <ul className="mt-2 space-y-1.5 text-sm text-fg-muted">
          <li>
            <strong className="font-medium text-fg">Say it out loud.</strong> Reading an answer
            silently teaches you to recognise it, not to produce it. The microphone button
            transcribes what you say and ticks off the beats you hit.
          </li>
          <li>
            <strong className="font-medium text-fg">Rate yourself honestly.</strong> Again brings a
            card back within the same session; Good pushes it out a few days. Marking something
            Easy that you fluffed simply hides it from you.
          </li>
          <li>
            <strong className="font-medium text-fg">Little and often.</strong> Fifteen minutes on
            four days beats an hour once. The gap between rehearsals is what makes a phrase stick.
          </li>
          <li>
            <strong className="font-medium text-fg">Shadow the hard ones.</strong> Listen plays the
            answer in a British voice - say it back over the top, matching the rhythm. That is the
            fastest route from understanding a sentence to being able to say it.
          </li>
        </ul>
      </Card>
    </div>
  );
}
