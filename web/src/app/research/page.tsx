import { Suspense } from "react";
import { BookOpenText, CalendarClock, Globe, Briefcase, Users, GraduationCap } from "lucide-react";
import type { Prisma, ResearchStatus, ResearchKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ProgressLink } from "@/components/navigation-progress";
import { StaleWhileLoading } from "@/components/stale-while-loading";
import { AddResearchDialog } from "@/components/research/add-research-dialog";
import { ResearchFilters } from "@/components/research/research-filters";
import { Stat, SectionTitle, EmptyState, Chip, Skeleton } from "@/components/ui";
import { STATUS_META, KIND_META, readyDaysLeft, host } from "@/lib/research";
import { formatDate, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type Row = Prisma.ResearchGetPayload<{
  include: { _count: { select: { jobs: true; contacts: true; certs: true } } };
}>;

function ResearchCard({ r }: { r: Row }) {
  const status = STATUS_META[r.status];
  const kind = KIND_META[r.kind];
  const left = readyDaysLeft(r);

  return (
    <ProgressLink
      href={`/research/${r.id}`}
      className={cn(
        "flex items-start gap-3 rounded-panel border bg-surface px-4 py-3 transition hover:bg-surface-2",
        left != null && left <= 3 ? "border-amber-500/40 hover:border-amber-500/60" : "border-line hover:border-line-2",
        r.archived && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className="grid h-9 w-9 shrink-0 place-items-center rounded-control bg-teal-500/10 text-teal-300"
      >
        <BookOpenText size={16} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="truncate text-sm font-medium text-fg">{r.title}</span>
          {r.pinned && <span className="text-2xs text-accent">pinned</span>}
        </div>
        <p className="flex min-w-0 items-center gap-1 truncate text-xs text-fg-subtle">
          {r.summary ?? (r.company && r.company !== r.title ? r.company : kind.label)}
        </p>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Chip className={status.chip}>
            <span className={cn("h-1.5 w-1.5 rounded-full", status.dot)} aria-hidden />
            {status.label}
          </Chip>
          <Chip className={kind.chip}>{kind.label}</Chip>
          {r._count.jobs > 0 && (
            <Chip className="bg-sky-500/10 text-sky-300 ring-sky-500/25">
              <Briefcase size={9} aria-hidden /> {r._count.jobs}
            </Chip>
          )}
          {r._count.contacts > 0 && (
            <Chip className="bg-purple-500/10 text-purple-300 ring-purple-500/25">
              <Users size={9} aria-hidden /> {r._count.contacts}
            </Chip>
          )}
          {r._count.certs > 0 && (
            <Chip className="bg-emerald-500/10 text-emerald-300 ring-emerald-500/25">
              <GraduationCap size={9} aria-hidden /> {r._count.certs}
            </Chip>
          )}
          {r.websiteUrl && (
            <span className="flex items-center gap-1 text-2xs text-fg-faint">
              <Globe size={9} aria-hidden /> {host(r.websiteUrl)}
            </span>
          )}
          {r.tags.slice(0, 3).map((t) => (
            <Chip key={t} className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">
              {t}
            </Chip>
          ))}
        </div>
      </div>

      <div className="shrink-0 text-right">
        {left != null ? (
          <p
            className={cn(
              "flex items-center justify-end gap-1 text-2xs",
              left < 0 ? "text-red-300" : left <= 3 ? "text-amber-300" : "text-fg-faint",
            )}
          >
            <CalendarClock size={10} aria-hidden />
            {left < 0 ? `${Math.abs(left)}d past` : left === 0 ? "today" : `in ${left}d`}
          </p>
        ) : (
          <p className="text-2xs text-fg-faint">no date</p>
        )}
        <p className="mt-0.5 text-2xs text-fg-faint">updated {formatDate(r.updatedAt)}</p>
      </div>
    </ProgressLink>
  );
}

export default async function ResearchPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = one(sp.q)?.trim();
  const status = one(sp.status);
  const kind = one(sp.kind);
  const archived = one(sp.archived) === "1";

  const AND: Prisma.ResearchWhereInput[] = [{ archived }];
  if (q) {
    AND.push({
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { company: { contains: q, mode: "insensitive" } },
        { summary: { contains: q, mode: "insensitive" } },
        { notesText: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  if (status && status !== "all") AND.push({ status: status as ResearchStatus });
  if (kind && kind !== "all") AND.push({ kind: kind as ResearchKind });

  const [rows, total, researching, ready, soon] = await Promise.all([
    prisma.research.findMany({
      where: { AND },
      include: { _count: { select: { jobs: true, contacts: true, certs: true } } },
      orderBy: [{ pinned: "desc" }, { readyBy: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
    }),
    prisma.research.count({ where: { archived: false } }),
    prisma.research.count({ where: { archived: false, status: { in: ["TO_DO", "RESEARCHING"] } } }),
    prisma.research.count({ where: { archived: false, status: "READY" } }),
    prisma.research.count({
      where: {
        archived: false,
        status: { not: "DONE" },
        readyBy: { lte: new Date(Date.now() + 14 * 86_400_000) },
      },
    }),
  ]);

  /*
   * Anything with a date in the next fortnight comes out on top. That is the
   * question this page answers first - what do I have to be ready for - and a
   * fair on Thursday should not sit under a sector overview from last month.
   */
  const urgent = rows.filter((r) => {
    const d = readyDaysLeft(r);
    return d != null && d <= 14;
  });
  const rest = rows.filter((r) => !urgent.includes(r));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Research</h1>
          <p className="mt-0.5 text-xs text-fg-faint">
            The deep dive before an application, a careers fair or an interview - what a company does,
            how it hires, and what to say. Linked to the jobs, the people and the certificates it is about.
          </p>
        </div>
        <AddResearchDialog />
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Research" value={total} hint="not archived" />
        <Stat
          label="In progress"
          value={researching}
          accent="text-amber-300"
          hint="to research or under way"
          href="/research?status=RESEARCHING"
          active={status === "RESEARCHING"}
        />
        <Stat
          label="Ready"
          value={ready}
          accent="text-emerald-300"
          hint="good to go"
          href="/research?status=READY"
          active={status === "READY"}
        />
        <Stat
          label="Due soon"
          value={soon}
          accent={soon > 0 ? "text-amber-300" : undefined}
          hint="ready-by in 14 days"
        />
      </div>

      <Suspense fallback={<Skeleton className="h-[52px] w-full" />}>
        <ResearchFilters total={rows.length} />
      </Suspense>

      <StaleWhileLoading className="space-y-6">
        {rows.length === 0 && (
          <EmptyState
            icon={<BookOpenText size={22} />}
            message={total === 0 ? "No research yet." : "Nothing matches these filters."}
            hint={
              total === 0
                ? "Start with the company you most want to get into, or the next interview in the diary."
                : "Clear a filter, or look in the archive."
            }
            action={total === 0 ? <AddResearchDialog /> : undefined}
          />
        )}

        {urgent.length > 0 && (
          <section className="space-y-2.5">
            <SectionTitle
              title="Get ready"
              count={urgent.length}
              blurb="a ready-by date in the next 14 days"
              accent="text-amber-300"
            />
            <div className="space-y-2">
              {urgent.map((r) => (
                <ResearchCard key={r.id} r={r} />
              ))}
            </div>
          </section>
        )}

        {rest.length > 0 && (
          <section className="space-y-2.5">
            <SectionTitle
              title={urgent.length > 0 ? "Everything else" : "Your research"}
              count={rest.length}
              blurb={archived ? "archived" : undefined}
              accent="text-teal-300"
            />
            <div className="space-y-2">
              {rest.map((r) => (
                <ResearchCard key={r.id} r={r} />
              ))}
            </div>
          </section>
        )}
      </StaleWhileLoading>
    </div>
  );
}
