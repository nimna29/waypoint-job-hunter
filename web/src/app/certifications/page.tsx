import { GraduationCap, PoundSterling, Sparkles, ExternalLink, Gift } from "lucide-react";
import type { CertPhase, CertStatus, CertTrack, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ProgressLink } from "@/components/navigation-progress";
import { StaleWhileLoading } from "@/components/stale-while-loading";
import { DemandBar } from "@/components/certs/demand-bar";
import { AddCertDialog } from "@/components/certs/add-cert-dialog";
import { Stat, SectionTitle, EmptyState, Chip } from "@/components/ui";
import {
  PHASE_META, PHASE_ORDER, TRACK_META, TRACK_ORDER, STATUS_META, ACTIVE_STATUSES,
  costChipLabel, hasSavingRoute, isFree, studyLabel, type DemandByTrack,
} from "@/lib/certs";
import { formatDate, formatDay, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type Row = Prisma.CertificationGetPayload<{ include: { _count: { select: { mentions: true } } } }>;

/* ------------------------------------------------------------------- card */

function CertCard({ c }: { c: Row }) {
  const status = STATUS_META[c.status];
  const track = TRACK_META[c.track];
  const free = isFree(c);
  const study = studyLabel(c.studyHours);

  return (
    <ProgressLink
      href={`/certifications/${c.id}`}
      className={cn(
        "flex items-start gap-3 rounded-panel border bg-surface px-4 py-3 transition hover:bg-surface-2",
        c.status === "PASSED" || c.status === "HELD"
          ? "border-emerald-500/30 hover:border-emerald-500/50"
          : "border-line hover:border-line-2",
        c.archived && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid h-9 w-9 shrink-0 place-items-center rounded-control text-xs font-semibold",
          free ? "bg-emerald-500/10 text-emerald-300" : "bg-white/[0.06] text-fg-muted",
        )}
      >
        {free ? <Gift size={16} /> : <GraduationCap size={16} />}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="truncate text-sm font-medium text-fg">{c.name}</span>
          {c.code && <span className="text-2xs text-fg-faint">{c.code}</span>}
          {c.pinned && <span className="text-2xs text-accent">pinned</span>}
        </div>
        <p className="truncate text-xs text-fg-subtle">
          {c.provider}
          {study ? ` · ${study}` : ""}
        </p>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Chip className={status.chip}>
            <span className={cn("h-1.5 w-1.5 rounded-full", status.dot)} aria-hidden />
            {status.label}
          </Chip>
          <Chip className={track.chip}>{track.short}</Chip>
          <Chip
            className={
              free
                ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25"
                : hasSavingRoute(c)
                  ? "bg-sky-500/10 text-sky-300 ring-sky-500/25"
                  : "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25"
            }
            title={c.freeRoute ?? undefined}
          >
            {costChipLabel(c)}
          </Chip>
          {c._count.mentions > 0 && (
            <Chip className="bg-sky-500/10 text-sky-300 ring-sky-500/25">
              {c._count.mentions} on your board
            </Chip>
          )}
        </div>

        {c.whyHim && <p className="mt-1.5 line-clamp-2 text-2xs leading-relaxed text-fg-faint">{c.whyHim}</p>}
      </div>

      <div className="shrink-0 text-right">
        <DemandBar
          adverts={c.demandAdverts}
          byTrack={c.demandByTrack as DemandByTrack | null}
          countable={c.demandCountable}
          showLabel={false}
          className="justify-end"
        />
        <p className="mt-1 text-2xs text-fg-faint">
          {c.demandCountable ? `${c.demandAdverts} adverts` : "not counted"}
        </p>
        {c.bookedFor && (
          <p className="mt-0.5 text-2xs text-pink-300">booked {formatDay(c.bookedFor)}</p>
        )}
      </div>
    </ProgressLink>
  );
}

/* ------------------------------------------------------------------- page */

export default async function CertificationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const track = one(sp.track);
  const status = one(sp.status);
  const freeOnly = one(sp.free) === "1";
  const archived = one(sp.archived) === "1";

  const AND: Prisma.CertificationWhereInput[] = [{ archived }];
  if (track && track !== "all") AND.push({ track: track as CertTrack });
  if (status && status !== "all") AND.push({ status: status as CertStatus });
  if (freeOnly) AND.push({ OR: [{ costGbp: 0 }, { freeRoute: { not: null } }] });

  const [certs, freeCount, activeCount, doneCount, corpus] = await Promise.all([
    prisma.certification.findMany({
      where: { AND },
      include: { _count: { select: { mentions: true } } },
      orderBy: [{ pinned: "desc" }, { order: "asc" }],
    }),
    prisma.certification.count({
      where: { archived: false, OR: [{ costGbp: 0 }, { freeRoute: { not: null } }] },
    }),
    prisma.certification.count({ where: { archived: false, status: { in: ACTIVE_STATUSES } } }),
    prisma.certification.count({ where: { archived: false, status: { in: ["PASSED", "HELD"] } } }),
    prisma.certification.findFirst({
      where: { demandCorpus: { gt: 0 } },
      select: { demandCorpus: true, demandCheckedAt: true },
      orderBy: { demandCheckedAt: "desc" },
    }),
  ]);

  /* What they have committed to spend, and it counts the list price of anything they
     has not paid for yet - a plan with four 400 pound exams in it should say so
     before they book the first one. */
  const plannedSpend = certs
    .filter((c) => ACTIVE_STATUSES.includes(c.status))
    .reduce((sum, c) => sum + (c.costPaidGbp ?? c.costGbp ?? 0), 0);

  /* Free first, then by how often employers ask for it. That is their rule from
     18 September 2026, written once here rather than in each section. */
  const ordered = [...certs].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const freeDiff = Number(isFree(b)) - Number(isFree(a));
    if (freeDiff) return freeDiff;
    const routeDiff = Number(hasSavingRoute(b)) - Number(hasSavingRoute(a));
    if (routeDiff) return routeDiff;
    if (b.demandAdverts !== a.demandAdverts) return b.demandAdverts - a.demandAdverts;
    return a.order - b.order;
  });

  const byPhase = new Map<CertPhase, Row[]>();
  for (const c of ordered) {
    const list = byPhase.get(c.phase) ?? [];
    list.push(c);
    byPhase.set(c.phase, list);
  }

  const filterHref = (patch: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    const merged = { track, status, free: freeOnly ? "1" : undefined, archived: archived ? "1" : undefined, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v && v !== "all") qs.set(k, v);
    const s = qs.toString();
    return s ? `/certifications?${s}` : "/certifications";
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Certifications</h1>
          <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-fg-faint">
            A two-year plan - certificates that help with the jobs you are applying for now, and the
            future-ready ones built up underneath them. Free routes first, and the demand numbers are counted from real job adverts
            rather than guessed at.
          </p>
        </div>
        <AddCertDialog />
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <Stat
          label="Free or reduced"
          value={freeCount}
          accent="text-emerald-300"
          hint="free, or a route that cuts the price"
          href={filterHref({ free: freeOnly ? undefined : "1" })}
          active={freeOnly}
        />
        <Stat label="Under way" value={activeCount} accent="text-amber-300" hint="planned, studying or booked" />
        <Stat label="Passed or held" value={doneCount} accent="text-emerald-300" hint="goes on the CV" />
        <Stat
          label="Committed spend"
          value={plannedSpend === 0 ? "£0" : `£${plannedSpend.toLocaleString("en-GB")}`}
          hint="on what is under way"
        />
        <Stat
          label="Adverts scanned"
          value={corpus?.demandCorpus?.toLocaleString("en-GB") ?? "-"}
          hint={corpus?.demandCheckedAt ? `checked ${formatDate(corpus.demandCheckedAt)}` : "run cert:demand"}
        />
      </div>

      {/* Filters. Plain links rather than a client component: there are three of
          them and they are all one value each. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <ProgressLink
          href={filterHref({ track: undefined })}
          className={cn(
            "rounded-chip px-2.5 py-1 text-2xs ring-1 ring-inset transition",
            !track || track === "all"
              ? "bg-white/[0.08] text-fg ring-line-2"
              : "bg-surface text-fg-subtle ring-line hover:text-fg",
          )}
        >
          Everything
        </ProgressLink>
        {TRACK_ORDER.filter((t) => t !== "OTHER").map((t) => (
          <ProgressLink
            key={t}
            href={filterHref({ track: t })}
            className={cn(
              "rounded-chip px-2.5 py-1 text-2xs ring-1 ring-inset transition",
              track === t
                ? "bg-white/[0.08] text-fg ring-line-2"
                : "bg-surface text-fg-subtle ring-line hover:text-fg",
            )}
          >
            {TRACK_META[t].label}
          </ProgressLink>
        ))}
        <span className="ml-auto text-2xs text-fg-faint">
          {certs.length} shown{archived ? " · archived" : ""}
        </span>
      </div>

      <StaleWhileLoading className="space-y-7">
        {certs.length === 0 && (
          <EmptyState
            icon={<GraduationCap size={22} />}
            message="Nothing here yet."
            hint="Run npm run cert:seed to load the plan from content/certifications, then npm run cert:demand to count what employers ask for."
          />
        )}

        {PHASE_ORDER.map((phase) => {
          const rows = byPhase.get(phase) ?? [];
          if (!rows.length) return null;
          const meta = PHASE_META[phase];
          return (
            <section key={phase} className="space-y-2.5">
              <SectionTitle
                title={meta.label}
                count={rows.length}
                blurb={meta.blurb}
                accent={
                  phase === "NOW"
                    ? "text-emerald-300"
                    : phase === "NEXT"
                      ? "text-sky-300"
                      : phase === "FUTURE"
                        ? "text-violet-300"
                        : undefined
                }
              />
              <div className="space-y-2">
                {rows.map((c) => (
                  <CertCard key={c.id} c={c} />
                ))}
              </div>
            </section>
          );
        })}
      </StaleWhileLoading>

      <div className="space-y-1.5 px-1 text-2xs leading-relaxed text-fg-faint">
        <p className="flex items-center gap-1.5">
          <Sparkles size={11} aria-hidden className="text-fg-subtle" />
          The plan itself lives in <code className="text-fg-subtle">content/certifications/*.json</code> - edit it
          there and run <code className="text-fg-subtle">npm run cert:seed</code>. Your status, dates, notes and
          what you paid are never overwritten by a re-seed.
        </p>
        <p className="flex items-center gap-1.5">
          <PoundSterling size={11} aria-hidden className="text-fg-subtle" />
          Prices are the list price in pounds and several need confirming on the vendor page before you book.
          What you actually paid goes on the certificate itself.
        </p>
        <p className="flex items-center gap-1.5">
          <ExternalLink size={11} aria-hidden className="text-fg-subtle" />
          Demand is counted by <code className="text-fg-subtle">npm run cert:demand</code> over this app&apos;s own
          jobs plus every harvested description in <code className="text-fg-subtle">data/sources</code>. Rerun it
          after a search sweep.
        </p>
      </div>
    </div>
  );
}
