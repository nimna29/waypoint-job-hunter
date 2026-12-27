import { Suspense } from "react";
import { Inbox, SearchX, Settings2 } from "lucide-react";
import { StaleWhileLoading } from "@/components/stale-while-loading";
import type { Prisma, JobTrack } from "@prisma/client";
import { prisma } from "@/lib/db";
import { FilterBar } from "@/components/filter-bar";
import { JobSelection } from "@/components/job-selection";
import { JobTable, type JobDoc } from "@/components/job-table";
import { isMarkedCopy } from "@/lib/job-docs";
import { AddJobDialog } from "@/components/add-job-dialog";
import { BackupButton } from "@/components/backup-button";
import { GeneralCvButton } from "@/components/general-cv-button";
import { AppliedPeriodStat } from "@/components/applied-period-stat";
import { Stat, SectionTitle, EmptyState, FilterBarSkeleton, buttonClass } from "@/components/ui";
import {
  ACTIVE_STATUSES, APPLIED_STATUSES, ENTRY_LEVELS, ENTRY_EMPLOYMENT, NEEDS_PDF_CHECKS, needsPdf,
} from "@/lib/constants";
import { followUpDueWhere, followUpOverdueWhere } from "@/lib/contacts";
import { todayUtc } from "@/lib/dates";
import { APPLIED_PERIODS, appliedSince, isAppliedPeriod } from "@/lib/applied-period";
import { formatDateTime } from "@/lib/utils";
import { TidyUpButton } from "@/components/tidy-up";
import { TrackSwitch } from "@/components/track-switch";
import { TRACK_META, OTHER_ONLY_CATEGORIES, isOtherCategory } from "@/lib/track";
import { countryName, isCountryCode } from "@/lib/countries";
import { getCountrySettings, sidesLabel, type TargetCountry } from "@/lib/target-countries";
import { countryText, getHome, homeBucketMeta, homeBuckets, otherBucketBlurb } from "@/lib/home";
import { getLimits } from "@/lib/limits";
import {
  PRIORITY_GROUPS, PRIORITY_GROUP_ORDER, PRIORITY_LIVE_STATUSES,
} from "@/lib/priority";
import { readPriority, priorityNotes } from "@/lib/priority-server";
import { SIZE_GROUPS, SMALL_TAG, STARTUP_TAG, sizeGroupOf } from "@/lib/company-size";
import { ProgressLink } from "@/components/navigation-progress";
import { ChipNav } from "@/components/chip-nav";
import { cn } from "@/lib/utils";
import type { Bucket } from "@prisma/client";

export type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * The current filters with one of them changed, as a URL.
 *
 * The stat tiles at the top of the board are links, and a link that threw away
 * the search box or the sort order every time it was pressed would be worse
 * than no link at all. Values equal to the board's defaults are dropped so the
 * URL stays short and "New, last 14 days" keeps meaning the bare path.
 */
const DEFAULTS: Record<string, string> = { status: "NEW", days: "14", minFit: "0", sort: "fit" };

function withFilter(sp: SP, patch: Record<string, string>, basePath = "/") {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const value = one(v);
    if (value) next.set(k, value);
  }
  // An empty value in the patch removes that filter rather than setting it blank.
  for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
  for (const [k, v] of Object.entries(DEFAULTS)) if (next.get(k) === v) next.delete(k);
  if (next.get("level") === "all") next.delete("level");
  const qs = next.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * The jobs on the Apply next list that are still worth showing: not applied to,
 * archived or rejected, and not past their closing date. A job drops off the
 * moment they move it on, with no session needed to tidy the list.
 */
function priorityLiveClause(ids: string[]): Prisma.JobWhereInput {
  return {
    id: { in: ids },
    status: { in: PRIORITY_LIVE_STATUSES },
    OR: [{ closingAt: null }, { closingAt: { gte: todayUtc() } }],
  };
}

/**
 * The region picked on the Apply next view, or null for all of them
 * (2026-10-24). Only a region this side actually has counts - the Other side
 * has no international table, so a stale "INTERNATIONAL_REMOTE" in the URL is
 * ignored rather than emptying the list.
 */
function regionOf(sp: SP, track: JobTrack, tables: Bucket[]): Bucket | null {
  /* Jobs Abroad filters by country instead (below), so a region left in an old
     link must not narrow it out of sight. */
  if (track === "ABROAD") return null;
  const region = one(sp.region) as Bucket | undefined;
  return region && tables.includes(region) ? region : null;
}

/**
 * Jobs Abroad's country filter, ?country=PH (2026-11-29, their words: "There
 * should be filters for the each as well"). ZZ is a job whose country is not
 * known yet. Only that board reads it - the home board has its own tables.
 */
function countryOf(sp: SP, track: JobTrack): string | null {
  if (track !== "ABROAD") return null;
  const c = one(sp.country)?.trim().toUpperCase();
  return c && (isCountryCode(c) || c === "ZZ") ? c : null;
}

/** Jobs Abroad holds IT and Other work since 2026-11-29: ?side=it or ?side=other. */
function sideOf(sp: SP, track: JobTrack): "it" | "other" | null {
  if (track !== "ABROAD") return null;
  const s = one(sp.side);
  return s === "it" || s === "other" ? s : null;
}

/** The permits named on a country's jobs, for its table heading - the reason
 *  each one is on the board at all. The part before any detail in brackets. */
function permitRoutes(rows: { visaRoute: string | null }[]): string {
  const heads = new Map<string, number>();
  for (const r of rows) {
    const h = r.visaRoute?.split(/ \(| - |;/)[0].trim();
    if (h) heads.set(h, (heads.get(h) ?? 0) + 1);
  }
  const top = [...heads.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([h]) => h);
  return top.length ? `${top.join(", ")}${heads.size > 2 ? " and others" : ""}` : "";
}

/** "A", "A and B", "A, B and C". */
function listOf(items: string[]) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function buildWhere(sp: SP, track: JobTrack, priorityIds: string[], tables: Bucket[]): Prisma.JobWhereInput {
  const q = one(sp.q)?.trim();
  const status = one(sp.status);
  const mode = one(sp.mode);
  const category = one(sp.category);
  const minFit = Number(one(sp.minFit) ?? 0);
  const level = one(sp.level);
  const needs = one(sp.needs);
  const assignment = one(sp.assignment);
  const applied = one(sp.applied);
  const priority = one(sp.priority) === "1";
  const small = one(sp.size) === "small";

  const where: Prisma.JobWhereInput = {};
  /* The side of the search comes first and is never optional: the IT board and
     the Other board share no rows. */
  const AND: Prisma.JobWhereInput[] = [{ track }];

  /* Jobs Abroad's own filters (2026-11-29): one country, and IT or Other work.
     Both apply on every view of that board, the Apply next list included. */
  const country = countryOf(sp, track);
  if (country) AND.push({ countryCode: country });
  const side = sideOf(sp, track);
  if (side === "other") AND.push({ category: { in: OTHER_ONLY_CATEGORIES } });
  else if (side === "it") AND.push({ category: { notIn: OTHER_ONLY_CATEGORIES } });

  if (q) {
    AND.push({
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { company: { contains: q, mode: "insensitive" } },
        { location: { contains: q, mode: "insensitive" } },
        { tags: { has: q } },
        { notesText: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  /*
   * The board defaults to NEW so every visit opens on jobs they have not triaged
   * yet, rather than on a pile that grows for ever. "all" is an explicit choice
   * in the URL, so it survives - only the absence of the parameter means NEW.
   */
  /* The Apply next view is its own status rule - New and In progress, minus
     anything closed - so an explicit status filter is ignored rather than
     combined into an empty table. */
  if (priority) {
    AND.push(priorityLiveClause(priorityIds));
    /* The region switch belongs to this view alone. The main board already
       splits into one table per region, so it ignores the parameter. */
    const region = regionOf(sp, track, tables);
    if (region) AND.push({ bucket: region });
  } else if (!status) {
    /* The assignment view is a to-do list, not a triage queue. An assignment
       only exists on a job they have already applied to, so defaulting to NEW
       would guarantee an empty table. */
    if (assignment === "1") AND.push({ status: { not: "ARCHIVED" } });
    /* "Applied in the last N days" means every applied status - a job that has
       already moved on to Interview was still sent in that window. */
    else if (isAppliedPeriod(applied)) AND.push({ status: { in: APPLIED_STATUSES } });
    else AND.push({ status: "NEW" });
  } else if (status === "all") AND.push({ status: { not: "ARCHIVED" } });
  else AND.push({ status: status as never });

  // Outstanding assignments: ticked, and not yet submitted.
  if (assignment === "1") AND.push({ hasAssignment: true, assignmentDoneAt: null });

  // Applied within a period: today, or the last 3 or 7 calendar days.
  if (isAppliedPeriod(applied)) AND.push({ appliedAt: { gte: appliedSince(Number(applied) as never) } });

  if (mode && mode !== "all") AND.push({ workMode: mode as never });
  if (category && category !== "all") AND.push({ category: category as never });
  if (minFit > 0) AND.push({ fitScore: { gte: minFit } });

  // The Small companies view: employers a search tagged under 250 staff.
  if (small) AND.push({ tags: { has: SMALL_TAG } });

  // "Entry level only": internships, entry-level, graduate and junior jobs.
  if (level === "entry") {
    AND.push({
      OR: [
        { experienceLevel: { in: ENTRY_LEVELS } },
        { employmentType: { in: ENTRY_EMPLOYMENT } },
      ],
    });
  } else if (level && level !== "all") {
    AND.push({ experienceLevel: level as never });
  }

  // "Needs a PDF": the postings whose pages refused to be read AND whose text
  // no other source supplied - the ones the user has to save themselves before they
  // can be scored at all.
  if (needs === "pdf") {
    AND.push({
      linkCheck: { in: NEEDS_PDF_CHECKS },
      OR: [{ description: null }, { description: "" }],
    });
  }

  if (AND.length) where.AND = AND;
  return where;
}

function freshnessClause(days: number): Prisma.JobWhereInput {
  if (days <= 0) return {};
  const cutoff = new Date(Date.now() - days * 86_400_000);
  // Unknown posting dates are kept rather than hidden.
  return { OR: [{ postedAt: { gte: cutoff } }, { postedAt: null }] };
}

function buildOrderBy(sort: string): Prisma.JobOrderByWithRelationInput[] {
  switch (sort) {
    case "posted":
      return [{ postedAt: { sort: "desc", nulls: "last" } }, { fitScore: { sort: "desc", nulls: "last" } }];
    case "discovered":
      return [{ discoveredAt: "desc" }];
    case "company":
      return [{ company: "asc" }, { fitScore: { sort: "desc", nulls: "last" } }];
    default:
      return [
        { pinned: "desc" },
        { fitScore: { sort: "desc", nulls: "last" } },
        { postedAt: { sort: "desc", nulls: "last" } },
      ];
  }
}

/**
 * The job board - one component for every side of the search.
 *
 * The dashboard at "/" renders it on the side the IT / Other switch has chosen;
 * the Jobs Abroad tab at "/abroad" renders it on the ABROAD side (2026-11-02,
 * their request: "clone the same job dashboard, use same UI components"). Every
 * link it builds starts from basePath, so a tile pressed on the Abroad tab
 * stays on the Abroad tab.
 */
export async function JobDashboard({
  sp,
  track,
  basePath = "/",
}: {
  sp: SP;
  track: JobTrack;
  basePath?: string;
}) {
  const link = (patch: Record<string, string>) => withFilter(sp, patch, basePath);
  /*
   * A tile that counts a STATUS across the whole side - Applied, Interview,
   * Applied in - has to leave the views first. The Apply next view is its own
   * status rule and ignores ?status, so pressed from there these tiles kept
   * priority=1 in the URL and the page did not change (their report, 2026-11-09:
   * "Apply Next work, but Applied, Interview like cards don't work"). The same
   * goes for Small companies, an assignment list or an applied-in window, each
   * of which would quietly narrow the list below the number on the tile. The
   * search box and the filter bar's own filters still carry over.
   */
  const statusLink = (patch: Record<string, string>) =>
    link({ priority: "", region: "", size: "", assignment: "", applied: "", ...patch });
  const priorityView = one(sp.priority) === "1";
  /* Small companies and startups, in their own two tables (2026-10-17). It is a
     filter like any other, so the New and 14-day defaults still apply. */
  const smallView = !priorityView && one(sp.size) === "small";
  /* An assignment sits on a job applied for weeks ago, so the 14-day default
     would hide the very rows this view exists to show. The same goes for the
     applied-in view: a job applied to today may have been posted a month ago. */
  /* The Apply next list is chosen by hand, and a job closing on Friday may have
     been posted a month ago - freshness would only hide what was picked. */
  const days = one(sp.assignment) === "1" || isAppliedPeriod(one(sp.applied)) || priorityView
    ? Number(one(sp.days) ?? 0)
    : Number(one(sp.days) ?? 14);
  const sort = one(sp.sort) ?? "fit";
  const meta = TRACK_META[track];
  /* The Apply next list, written by a session after each search. */
  const [priorityFile, home, limits] = await Promise.all([readPriority(), getHome(prisma), getLimits(prisma)]);
  /* This side's tables and what they are called - the user's own area, the rest
     of their country, remote abroad (Settings > Where you search, lib/home.ts). */
  const tables = homeBuckets(track, home);
  const tableMeta = homeBucketMeta(home, limits);
  const priority = priorityNotes(priorityFile, track);
  const priorityIds = Object.keys(priority);
  const region = priorityView ? regionOf(sp, track, tables) : null;

  const base = buildWhere(sp, track, priorityIds, tables);
  const fresh = freshnessClause(days);
  const where: Prisma.JobWhereInput = { AND: [base, fresh] };

  /* Jobs Abroad (2026-11-29): the user's countries (Settings > Countries), and
     for the filter counts, what each country and each kind of work would show
     with every other filter left as it is. Started now, awaited below. The
     country list is read on every board, because the Add job dialog can be
     switched to Jobs Abroad from any of them. */
  const abroad = track === "ABROAD";
  const country = countryOf(sp, track);
  const side = sideOf(sp, track);
  const abroadData = Promise.all([
    getCountrySettings(prisma),
    abroad
      ? prisma.job.groupBy({
          by: ["countryCode"],
          where: { AND: [buildWhere({ ...sp, country: undefined }, track, priorityIds, tables), fresh] },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    abroad
      ? prisma.job.groupBy({
          by: ["category"],
          where: { AND: [buildWhere({ ...sp, side: undefined }, track, priorityIds, tables), fresh] },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);

  const [
    jobs, totalMatchingIgnoringFreshness, pipeline, lastRun, inOtherStatuses,
    assignmentsOutstanding, assignmentsOverdue, followUpsDue, followUpsOverdue,
    appliedInPeriods, newByTrack, priorityLiveCount, priorityByRegion,
  ] =
    await Promise.all([
      prisma.job.findMany({ where, orderBy: buildOrderBy(sort) }),
      prisma.job.count({ where: base }),
      prisma.job.groupBy({ by: ["status"], where: { track }, _count: { _all: true } }),
      prisma.searchRun.findFirst({ where: { track }, orderBy: { createdAt: "desc" } }),
      // How much the default NEW view is hiding, so it never looks like jobs vanished.
      /* Not in the assignment or applied-in views, which show other statuses
         by design and never hide anything behind a New default. */
      one(sp.status) || one(sp.assignment) === "1" || isAppliedPeriod(one(sp.applied)) || priorityView
        ? Promise.resolve(0)
        : prisma.job.count({ where: { track, status: { notIn: ["NEW", "ARCHIVED"] } } }),
      /* Counted across the whole board, never just the rows in view - a task
         due on Friday must not disappear because the freshness filter moved. */
      prisma.job.count({
        where: { track, hasAssignment: true, assignmentDoneAt: null, status: { not: "ARCHIVED" } },
      }),
      prisma.job.count({
        where: {
          track,
          hasAssignment: true,
          assignmentDoneAt: null,
          status: { not: "ARCHIVED" },
          assignmentDueAt: { lt: todayUtc() },
        },
      }),
      /* People they owe a message. Counted here rather than only on the Network
         tab because a follow-up that is out of sight does not get sent, and the
         cadence is the whole value of outreach. */
      prisma.contact.count({ where: followUpDueWhere() }),
      prisma.contact.count({
        where: followUpOverdueWhere(),
      }),
      /* Applications sent today, and in the last 3 and 7 days. All three come
         with the page so the tile's switch never waits on the server. Counted
         across the whole board, like the pipeline figures. */
      Promise.all(
        APPLIED_PERIODS.map((p) =>
          prisma.job.count({
            where: { track, status: { in: APPLIED_STATUSES }, appliedAt: { gte: appliedSince(p.days) } },
          }),
        ),
      ),
      /* What is waiting on each side, for the badges on the switch - counted
         the way the default board shows them, New and posted in 14 days. */
      prisma.job.groupBy({
        by: ["track"],
        where: { AND: [{ status: "NEW" }, freshnessClause(14)] },
        _count: { _all: true },
      }),
      /* What is left on the Apply next list - counted live, so the tile goes
         down as they apply, without waiting for the next search. */
      priorityIds.length
        ? prisma.job.count({ where: { track, ...priorityLiveClause(priorityIds) } })
        : Promise.resolve(0),
      /* The same list split by region, for the counts on the region switch.
         Counted without the region filter, so every button shows its own
         number whichever one is on. */
      priorityView && priorityIds.length
        ? prisma.job.groupBy({
            by: ["bucket"],
            where: { track, ...priorityLiveClause(priorityIds) },
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);

  /*
   * The generated Word files, so a row can offer them directly.
   *
   * Fetched in a second query keyed on the jobs already in hand rather than as
   * an `include`: the table needs three columns of three attachments, not every
   * uploaded PDF and screenshot with its bytes attached to each job.
   */
  const generated = jobs.length
    ? await prisma.attachment.findMany({
        where: {
          jobId: { in: jobs.map((j) => j.id) },
          kind: { in: ["TAILORED_CV", "COVER_LETTER"] },
        },
        select: {
          id: true,
          jobId: true,
          filename: true,
          kind: true,
          createdAt: true,
          /* The ATS simulation of this exact file, so the board can warn that a
             CV will not clear a keyword filter before they send it. */
          atsScores: { select: { score: true, band: true } },
        },
        orderBy: { createdAt: "desc" },
      })
    : [];

  /*
   * One CV and one letter per row, nothing more.
   *
   * Rebuilding a CV or writing a new letter leaves older versions on the job -
   * several download buttons in an Actions column that already has Apply and
   * delete. The row is for grabbing the file to send, so it shows the newest of
   * each kind only, and never a legacy highlighted review copy. Everything else
   * is still on the job page under Files.
   */
  const docsByJob: Record<string, JobDoc[]> = {};
  for (const a of generated) {
    if (isMarkedCopy(a.filename)) continue;
    const list = (docsByJob[a.jobId] ??= []);
    // `generated` is newest-first, so the first of each kind is the current one.
    if (list.some((d) => d.kind === a.kind)) continue;
    const ats = a.atsScores[0];
    list.push({
      id: a.id,
      filename: a.filename,
      kind: a.kind,
      ats: ats ? { score: ats.score, band: ats.band } : null,
    });
  }

  const hiddenByFreshness = Math.max(0, totalMatchingIgnoringFreshness - jobs.length);

  const [countrySettings, countryGroups, categoryGroups] = await abroadData;
  const targets: TargetCountry[] = countrySettings.targets;
  const countryCounts = new Map<string, number>();
  for (const g of countryGroups) {
    const c = isCountryCode(g.countryCode) ? g.countryCode.toUpperCase() : "ZZ";
    countryCounts.set(c, (countryCounts.get(c) ?? 0) + g._count._all);
  }
  const sideCounts = { it: 0, other: 0 };
  for (const g of categoryGroups) sideCounts[isOtherCategory(g.category) ? "other" : "it"] += g._count._all;
  /* The user's countries in their order, then any other country that has jobs
     (most first), then the jobs whose country is not known yet. */
  const targetCodes = targets.map((t) => t.code);
  const countryOrder = [
    ...targetCodes,
    ...[...countryCounts.keys()]
      .filter((c) => !targetCodes.includes(c) && c !== "ZZ")
      .sort((a, b) => countryCounts.get(b)! - countryCounts.get(a)! || countryName(a).localeCompare(countryName(b), "en")),
    ...(countryCounts.has("ZZ") ? ["ZZ"] : []),
  ];
  if (country && !countryOrder.includes(country)) countryOrder.push(country);
  const allCountriesCount = [...countryCounts.values()].reduce((n, v) => n + v, 0);
  // The IT / Other filter appears once Other work abroad is in play at all.
  const showSides = targets.some((t) => t.other) || sideCounts.other > 0;

  const byBucket = (b: (typeof jobs)[number]["bucket"]) => jobs.filter((j) => j.bucket === b);
  const newCounts = Object.fromEntries(newByTrack.map((g) => [g.track, g._count._all]));
  const countBy = (s: string) => pipeline.find((p) => p.status === s)?._count._all ?? 0;
  const activeCount = ACTIVE_STATUSES.reduce((n, s) => n + countBy(s), 0);
  /*
   * Everything they have ever applied to, not just what is still sitting at
   * APPLIED. Moving a job to Interview or Not selected used to take it out of
   * this figure, which made the running total go down as the search went well.
   */
  const appliedTotal = APPLIED_STATUSES.reduce((n, s) => n + countBy(s), 0);
  const awaitingReply = countBy("APPLIED");
  const strong = jobs.filter((j) => (j.fitScore ?? 0) >= 8).length;
  const needsPdfCount = jobs.filter(needsPdf).length;
  const appliedPeriods = APPLIED_PERIODS.map((p, i) => ({
    days: p.days,
    count: appliedInPeriods[i],
    hint:
      p.days === 1
        ? "since midnight"
        : `since ${appliedSince(p.days).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`,
    href: statusLink({ applied: String(p.days), days: "0", status: "", needs: "" }),
  }));
  const appliedParam = one(sp.applied);
  const smallCount = jobs.filter((j) => j.tags.includes(SMALL_TAG)).length;
  const startupCount = jobs.filter((j) => j.tags.includes(STARTUP_TAG)).length;
  const entryCount = jobs.filter(
    (j) =>
      ENTRY_LEVELS.includes(j.experienceLevel) ||
      ENTRY_EMPLOYMENT.includes(j.employmentType),
  ).length;

  return (
    <JobSelection
      jobs={jobs.map((j) => ({ id: j.id, title: j.title, company: j.company, status: j.status, pinned: j.pinned }))}
      track={track}
      className="space-y-6"
    >
      {/* ---- header ---- */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-end gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-fg">{meta.title}</h1>
            <p className="mt-0.5 text-xs text-fg-faint">
              {lastRun
                ? `Last search: ${lastRun.label} · ${formatDateTime(lastRun.createdAt)}`
                : track === "ABROAD"
                  ? "No Jobs Abroad search yet - ask Claude Code or a connected agent to run one."
                  : "Collected adverts lists what the daily search found. Add the ones you like."}
            </p>
          </div>
          {/* Jobs Abroad is its own tab, so the IT / Other switch is not shown there. */}
          {track === "ABROAD" ? (
            <p className="max-w-md text-xs text-fg-faint">{meta.blurb}</p>
          ) : (
            <TrackSwitch track={track} newCounts={newCounts} />
          )}
        </div>
        {/* Wraps as a row of whole buttons on a narrow screen, rather than
            squeezing each label onto two lines. */}
        <div className="flex flex-wrap items-center gap-2 [&>*]:shrink-0 [&>*]:whitespace-nowrap">
          {/* Each side gets the general CV written for it. The Other CV renders
              nothing until it has been built. */}
          {track !== "OTHER" ? (
            <>
              <GeneralCvButton />
              <GeneralCvButton variant="cyber" />
              <GeneralCvButton variant="balanced" />
            </>
          ) : (
            <GeneralCvButton variant="other" />
          )}
          <BackupButton />
          {/* What the daily search found and nobody has looked at yet (2026-12-26). */}
          <ProgressLink href="/adverts" className={buttonClass()}>
            <Inbox size={13} aria-hidden /> Collected adverts
          </ProgressLink>
          {/* Old, low-match and closed jobs, archived in one go (2026-12-26). */}
          {countBy("NEW") > 0 && <TidyUpButton track={track} />}
          <AddJobDialog
            track={track}
            countries={targetCodes}
            defaultCountry={country ?? targetCodes[0]}
            home={home.country}
            locationExample={[home.town, home.area].filter(Boolean).join(", ")}
          />
        </div>
      </header>

      {/*
        The stats are the filters.
        Every tile except "In view" has a list behind it, so each one is a link
        that applies exactly the filter it counts, and lights up when that
        filter is the one already on. A counter you cannot get from to the
        things it counted is just decoration.
      */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 2xl:grid-cols-12">
        <Stat
          label="In view"
          value={jobs.length}
          hint={`of ${totalMatchingIgnoringFreshness} matching`}
        />
        {/* Claude's suggested order, not the fit score: a deadline on Friday
            outranks a better score with none. Written after every search. */}
        <Stat
          label="Apply next"
          value={priorityLiveCount}
          accent={priorityLiveCount > 0 ? "text-violet-300" : undefined}
          hint={
            priorityFile?.updatedAt
              ? `ranked ${new Date(priorityFile.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
              : "no list yet"
          }
          href={link({
            priority: "1", status: "", days: "", minFit: "", level: "", needs: "", assignment: "", applied: "", size: "",
          })}
          active={priorityView}
        />
        {/* Employers under 250 staff, startups first - the separate view they asked
            for on 2026-10-17. Counts what is in view, like Strong and Entry level. */}
        <Stat
          label="Small companies"
          value={smallCount}
          accent={smallCount > 0 ? "text-lime-300" : undefined}
          hint={startupCount ? `${startupCount} startup${startupCount === 1 ? "" : "s"}` : "under 250 staff"}
          href={link({ size: "small", priority: "" })}
          active={smallView}
        />
        <Stat
          label="Strong (8+)"
          value={strong}
          accent="text-emerald-300"
          hint="apply first"
          href={link({ minFit: "8" })}
          active={one(sp.minFit) === "8"}
        />
        <Stat
          label="Entry level"
          value={entryCount}
          accent="text-teal-300"
          hint={track === "OTHER" ? "little or no experience" : "intern/grad/junior"}
          href={link({ level: "entry" })}
          active={one(sp.level) === "entry"}
        />
        <Stat
          label="Needs a PDF"
          value={needsPdfCount}
          accent={needsPdfCount > 0 ? "text-orange-300" : undefined}
          hint="link blocked"
          href={link({ needs: "pdf" })}
          active={one(sp.needs) === "pdf"}
        />
        <Stat
          label="Active pipeline"
          value={activeCount}
          accent="text-sky-300"
          hint="not yet closed"
          href={track === "ABROAD" ? "/pipeline?track=abroad" : "/pipeline"}
        />
        <Stat
          label="Applied"
          value={appliedTotal}
          accent="text-amber-300"
          hint={
            appliedTotal === awaitingReply
              ? "total applications"
              : `${awaitingReply} awaiting a reply`
          }
          href={statusLink({ status: "APPLIED", days: "0" })}
          active={one(sp.status) === "APPLIED"}
        />
        {/* The pace of the search: how many went out today, in 3 days, in 7. */}
        <AppliedPeriodStat
          periods={appliedPeriods}
          active={isAppliedPeriod(appliedParam) ? (Number(appliedParam) as never) : undefined}
        />
        <Stat
          label="Interview"
          value={countBy("INTERVIEW")}
          accent="text-pink-300"
          href={statusLink({ status: "INTERVIEW", days: "0" })}
          active={one(sp.status) === "INTERVIEW"}
        />
        {/* The tasks employers set after applying. A link, not a plain figure -
            the whole point is to get from the number to the list of jobs. */}
        <Stat
          label="Assignments"
          value={assignmentsOutstanding}
          accent={
            assignmentsOverdue > 0
              ? "text-red-300"
              : assignmentsOutstanding > 0
                ? "text-amber-300"
                : undefined
          }
          hint={
            assignmentsOverdue > 0
              ? `${assignmentsOverdue} overdue`
              : assignmentsOutstanding > 0
                ? "to do"
                : "none outstanding"
          }
          href={`${basePath}?assignment=1`}
          active={one(sp.assignment) === "1"}
        />
        {/* The people half of the search. A referral is worth roughly fifteen
            applications, and the only thing that kills one is silence. */}
        <Stat
          label="Follow up"
          value={followUpsDue}
          accent={
            followUpsOverdue > 0
              ? "text-red-300"
              : followUpsDue > 0
                ? "text-amber-300"
                : undefined
          }
          hint={
            followUpsOverdue > 0
              ? `${followUpsOverdue} late`
              : followUpsDue > 0
                ? "people waiting"
                : "network is clear"
          }
          href="/network?due=1"
        />
      </div>

      {/* ---- filters ---- */}
      <Suspense fallback={<FilterBarSkeleton />}>
        <FilterBar
          hiddenByFreshness={hiddenByFreshness}
          hiddenByStatus={inOtherStatuses}
          track={track}
        />
      </Suspense>

      {/* Everything below the filters is the RESULT of the filters, so it fades
          together while the next set is on its way. */}
      <StaleWhileLoading className="space-y-6" sources={["filters", "bulk"]}>
      {/* ---- the Apply next view's region switch (2026-10-24) ----
          Links rather than buttons, like the tiles: the region lives in the URL,
          so it survives a refresh and the remembered filters. Shown whenever
          the list has anything on it, so an empty region can always be left. */}
      {priorityView && priorityLiveCount > 0 && !abroad && tables.length > 1 && (
        <ChipNav
          label="Apply next by region"
          items={[null, ...tables].map((b) => ({
            key: b ?? "all",
            text: b ? tableMeta[b].short : "All regions",
            count: b ? priorityByRegion.find((g) => g.bucket === b)?._count._all ?? 0 : priorityLiveCount,
            href: link({ region: b ?? "" }),
            on: b === region,
          }))}
        />
      )}

      {/* ---- Jobs Abroad: a filter per country, and IT or Other work (2026-11-29) ----
          Every country on the user's list is here, with what it would show under
          the other filters - a 0 included, so a country with nothing yet is still
          one press away. The list and its order are Settings > Countries. */}
      {abroad && (
        <div className="flex flex-wrap items-center gap-2">
          {countryOrder.length > 0 && (
            <ChipNav
              label="Jobs Abroad by country"
              items={[null, ...countryOrder].map((c) => ({
                key: c ?? "all",
                text: c ? countryName(c) : "All countries",
                count: c ? countryCounts.get(c) ?? 0 : allCountriesCount,
                href: link({ country: c ?? "" }),
                on: c === country,
              }))}
            />
          )}
          {showSides && (
            <ChipNav
              label="Jobs Abroad by kind of work"
              items={(
                [
                  [null, "All work", sideCounts.it + sideCounts.other],
                  ["it", "IT", sideCounts.it],
                  ["other", "Other jobs", sideCounts.other],
                ] as const
              ).map(([s, text, count]) => ({
                key: s ?? "all",
                text,
                count,
                href: link({ side: s ?? "" }),
                on: s === side,
              }))}
            />
          )}
          <ProgressLink
            href="/settings/countries"
            className="flex h-8 items-center gap-1.5 rounded-control px-2 text-xs text-fg-subtle transition hover:text-fg"
          >
            <Settings2 size={13} aria-hidden />
            {targets.length ? "Edit countries" : "Choose your countries"}
          </ProgressLink>
        </div>
      )}

      {/*
        With nothing to show, one empty state - not three identical "no jobs
        match" panels under three headings that are all zero.
      */}
      {jobs.length === 0 && (
        <EmptyState
          icon={<SearchX size={22} />}
          message={
            // Nothing on this side at all: no filter is to blame.
            pipeline.length === 0
              ? "No jobs here yet."
              : country
              ? priorityView
                ? `Nothing on the Apply next list in ${countryName(country)}.`
                : `No jobs in ${countryName(country)} match these filters.`
              : priorityView && region
              ? `Nothing on the Apply next list in ${tableMeta[region].short}.`
              : priorityView
              ? "Nothing left on the Apply next list."
              : smallView
                ? "No small-company jobs match these filters."
                : "No jobs match these filters."
          }
          hint={
            pipeline.length === 0
              ? abroad
                ? "Choose your countries above, then add a job by hand or have a connected agent search there."
                : "Pick some from Collected adverts, where the daily search puts what it finds, or paste a link into Add job manually."
              : country
              ? totalMatchingIgnoringFreshness > 0
                ? `${totalMatchingIgnoringFreshness} jobs there match everything except the freshness window. Widen it above.`
                : "Pick another country above, or ask Claude Code for a Jobs Abroad search there."
              : priorityView && region
              ? "Pick another region above, or All regions."
              : smallView && totalMatchingIgnoringFreshness === 0
              ? "Ask Claude Code for a small-company search - it tags employers under 250 staff."
              : priorityView
              ? priorityIds.length
                ? "Everything on it has been applied to, archived or has closed. Ask Claude Code to re-rank after the next search."
                : "Ask Claude Code to run a search and rank what to apply to first."
              : totalMatchingIgnoringFreshness > 0
              ? `${totalMatchingIgnoringFreshness} jobs match everything except the freshness window. Widen it above.`
              : "Clear a filter or two, or ask Claude Code to run a search."
          }
          action={
            pipeline.length === 0 && !abroad ? (
              <ProgressLink href="/adverts" className={buttonClass("primary")}>
                <Inbox size={13} aria-hidden /> Look through collected adverts
              </ProgressLink>
            ) : undefined
          }
        />
      )}

      {/* ---- the Apply next view: one table per group, in the ranked order ---- */}
      {priorityView && jobs.length > 0 && (
        <>
          <p className="text-xs text-fg-faint">
            Suggested order
            {priorityFile?.basis ? ` - ${priorityFile.basis}` : ""}
            {priorityFile?.updatedAt ? `, ranked ${formatDateTime(new Date(priorityFile.updatedAt))}` : ""}.
            A job leaves this list when you mark it applied or archived, or its closing date passes.
          </p>
          {PRIORITY_GROUP_ORDER.map((group) => {
            const rows = jobs
              .filter((j) => priority[j.id]?.group === group)
              .sort((a, b) => priority[a.id].rank - priority[b.id].rank);
            if (!rows.length) return null;
            const g = PRIORITY_GROUPS[group];
            return (
              <section key={group} className="space-y-2.5">
                <SectionTitle title={g.label} count={rows.length} blurb={g.blurb} accent={g.accent} />
                <JobTable
                  jobs={rows}
                  docsByJob={docsByJob}
                  priority={priority}
                  caption={`${g.label} - ${g.blurb}`}
                />
              </section>
            );
          })}
        </>
      )}

      {/* ---- the Small companies view: startups, then the other small employers ---- */}
      {smallView && jobs.length > 0 && (
        <>
          <p className="text-xs text-fg-faint">
            Employers under 250 staff, tagged by a search from the size a job board or the employer
            states - never guessed. They stay on the main board too.
          </p>
          {SIZE_GROUPS.map((g) => {
            const rows = jobs.filter((j) => sizeGroupOf(j.tags) === g.key);
            return (
              <section key={g.key} className="space-y-2.5">
                <SectionTitle title={g.label} count={rows.length} blurb={g.blurb} accent={g.accent} />
                {rows.length === 0 ? (
                  <p className="rounded-panel border border-dashed border-line px-4 py-3 text-xs text-fg-faint">
                    Nothing here under the current filters.
                  </p>
                ) : (
                  <JobTable jobs={rows} docsByJob={docsByJob} caption={`${g.label} - ${g.blurb}`} />
                )}
              </section>
            );
          })}
        </>
      )}

      {/* ---- Jobs Abroad: one table per country, in the user's order (2026-11-29) ---- */}
      {!priorityView && !smallView && jobs.length > 0 && abroad && (() => {
        const byCode = new Map<string, typeof jobs>();
        for (const j of jobs) {
          const c = isCountryCode(j.countryCode) ? j.countryCode.toUpperCase() : "ZZ";
          const list = byCode.get(c);
          if (list) list.push(j);
          else byCode.set(c, [j]);
        }
        const order = [
          ...countryOrder.filter((c) => byCode.has(c)),
          ...[...byCode.keys()].filter((c) => !countryOrder.includes(c)),
        ];
        const target = new Map(targets.map((t) => [t.code, t]));
        /* A country on their list with nothing in view gets one shared line,
           not a heading and an empty panel each. */
        const quiet = country ? [] : targets.filter((t) => !byCode.has(t.code)).map((t) => countryName(t.code));
        return (
          <>
            {order.map((c) => {
              const rows = byCode.get(c)!;
              const t = target.get(c);
              const permits = permitRoutes(rows);
              const blurb =
                c === "ZZ"
                  ? "Country not known yet - a search fills it in when it reads the advert"
                  : t
                    ? [sidesLabel(t), permits && `Permit: ${permits}`].filter(Boolean).join(" · ")
                    : "Not on your country list - add it in Settings > Countries";
              return (
                <section key={c} className="space-y-2.5">
                  <SectionTitle title={countryName(c)} count={rows.length} blurb={blurb} accent="text-emerald-300" />
                  <JobTable jobs={rows} docsByJob={docsByJob} caption={`${countryName(c)} - ${blurb}`} />
                </section>
              );
            })}
            {quiet.length > 0 && (
              <p className="rounded-panel border border-dashed border-line px-4 py-3 text-xs text-fg-faint">
                Nothing in view for {listOf(quiet)} under the current filters.
              </p>
            )}
          </>
        );
      })()}

      {/* ---- the tables: the user's area, the rest of their country, and on the IT
          side remote jobs abroad. A job in none of them - found before the home
          country changed - still gets a table, so nothing is ever hidden. ---- */}
      {!priorityView && !smallView && jobs.length > 0 && !abroad && [
        ...tables,
        ...(["SCOTLAND", "UK", "INTERNATIONAL_REMOTE"] as const).filter((b) => !tables.includes(b) && jobs.some((j) => j.bucket === b)),
      ].map((bucket) => {
        const rows = byBucket(bucket);
        const bucketMeta =
          track === "OTHER" && bucket === "INTERNATIONAL_REMOTE"
            ? { ...tableMeta[bucket], label: `Outside ${countryText(home.country)}`, blurb: "Found before you changed your home country" }
            : tableMeta[bucket];
        const blurb = (track === "OTHER" && otherBucketBlurb(bucket, limits)) || bucketMeta.blurb;
        return (
          <section key={bucket} className="space-y-2.5">
            <SectionTitle
              title={bucketMeta.label}
              count={rows.length}
              blurb={blurb}
              accent={bucketMeta.accent}
            />
            {/* A bucket with nothing in it gets one quiet line, not a
                full-height dashed panel repeating what the 0 already said. */}
            {rows.length === 0 ? (
              <p className="rounded-panel border border-dashed border-line px-4 py-3 text-xs text-fg-faint">
                Nothing here under the current filters.
              </p>
            ) : (
              <JobTable
                jobs={rows}
                docsByJob={docsByJob}
                caption={`${bucketMeta.label} - ${blurb}`}
              />
            )}
          </section>
        );
      })}
      </StaleWhileLoading>
    </JobSelection>
  );
}
