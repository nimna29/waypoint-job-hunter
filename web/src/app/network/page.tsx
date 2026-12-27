import { Suspense } from "react";
import { Users, CalendarClock, ExternalLink, Building2, Globe } from "lucide-react";
import type { Prisma, ContactStage, ContactKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getHome, isScotland, type HomeSettings } from "@/lib/home";
import { ProgressLink } from "@/components/navigation-progress";
import { StaleWhileLoading } from "@/components/stale-while-loading";
import { AddContactDialog } from "@/components/contacts/add-contact-dialog";
import { NetworkFilters } from "@/components/contacts/network-filters";
import { Stat, SectionTitle, EmptyState, Chip, Skeleton } from "@/components/ui";
import {
  STAGE_META, STAGE_ORDER, KIND_META, LIVE_STAGES, followUpDueWhere, followUpOverdueWhere, followUpDue,
  followUpDaysLeft, initials,
} from "@/lib/contacts";
import { formatDate, relativeDays, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type Row = Prisma.ContactGetPayload<{
  include: { jobs: { include: { job: { select: { id: true; title: true; fitScore: true } } } } };
}>;

/* ------------------------------------------------------------------- card */

/** "https://www.acme.com/careers" -> "acme.com", for the card's second line. */
function host(u: string | null) {
  if (!u) return null;
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
}

/**
 * Companies read best in the order the user searches in: priority first (the
 * `priority-A` tag a session writes), then their own town, then the places of
 * their area in the order they listed them (Settings > Where you search).
 */
const cityOrder = (h: HomeSettings) =>
  [h.town, ...h.areaPlaces, ...(isScotland(h) ? ["Dundee", "Glasgow", "Edinburgh"] : [])].filter(Boolean).map((p) => p.toLowerCase());
const byTargetOrder = (cities: string[]) => (a: Row, b: Row) => {
  const pri = (r: Row) => r.tags.find((t) => t.startsWith("priority-"))?.slice(9) ?? "Z";
  const city = (r: Row) => {
    const i = cities.indexOf((r.location ?? "").toLowerCase());
    return i === -1 ? cities.length : i;
  };
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return pri(a).localeCompare(pri(b)) || city(a) - city(b) || a.name.localeCompare(b.name);
};

function ContactCard({ c }: { c: Row }) {
  const stage = STAGE_META[c.stage];
  const kind = KIND_META[c.kind];
  const isCompany = c.kind === "COMPANY";
  const due = followUpDue(c);
  const daysLeft = followUpDaysLeft(c);

  return (
    <ProgressLink
      href={`/network/${c.id}`}
      className={cn(
        "flex items-start gap-3 rounded-panel border bg-surface px-4 py-3 transition hover:bg-surface-2",
        due ? "border-amber-500/40 hover:border-amber-500/60" : "border-line hover:border-line-2",
        c.archived && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid h-9 w-9 shrink-0 place-items-center text-xs font-semibold",
          isCompany
            ? "rounded-control bg-orange-500/10 text-orange-300"
            : "rounded-full bg-white/[0.06] text-fg-muted",
        )}
      >
        {isCompany ? <Building2 size={16} /> : initials(c.name)}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="truncate text-sm font-medium text-fg">{c.name}</span>
          {c.pinned && <span className="text-2xs text-accent">pinned</span>}
        </div>
        {isCompany ? (
          <p className="flex min-w-0 items-center gap-1 truncate text-xs text-fg-subtle">
            {c.role ?? "Company"}
            {c.location ? ` · ${c.location}` : ""}
            {c.companyUrl && (
              <>
                {" · "}
                <Globe size={10} aria-hidden className="shrink-0" />
                <span className="truncate">{host(c.companyUrl)}</span>
              </>
            )}
          </p>
        ) : (
          <p className="truncate text-xs text-fg-subtle">
            {c.role ? `${c.role}` : "role unknown"}
            {c.company ? ` · ${c.company}` : ""}
            {c.location ? ` · ${c.location}` : ""}
          </p>
        )}

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Chip className={stage.chip}>
            <span className={cn("h-1.5 w-1.5 rounded-full", stage.dot)} aria-hidden />
            {stage.short}
          </Chip>
          {!isCompany && <Chip className={kind.chip}>{kind.label}</Chip>}
          {c.tags.slice(0, 3).map((t) => (
            <Chip key={t} className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">
              {t}
            </Chip>
          ))}
          {c.jobs.map((l) => (
            <Chip key={l.jobId} className="bg-sky-500/10 text-sky-300 ring-sky-500/25" title={l.job.title}>
              <ExternalLink size={9} aria-hidden />
              <span className="max-w-[14rem] truncate">{l.job.title}</span>
            </Chip>
          ))}
        </div>

        {c.notesText && (
          <p className="mt-1.5 line-clamp-1 text-2xs text-fg-faint">{c.notesText}</p>
        )}
      </div>

      <div className="shrink-0 text-right">
        {daysLeft != null ? (
          <p
            className={cn(
              "flex items-center justify-end gap-1 text-2xs",
              daysLeft < 0 ? "text-red-300" : daysLeft === 0 ? "text-amber-300" : "text-fg-faint",
            )}
          >
            <CalendarClock size={10} aria-hidden />
            {daysLeft < 0
              ? `${Math.abs(daysLeft)}d late`
              : daysLeft === 0
                ? "today"
                : `in ${daysLeft}d`}
          </p>
        ) : (
          <p className="text-2xs text-fg-faint">no follow-up set</p>
        )}
        <p className="mt-0.5 text-2xs text-fg-faint">
          {c.lastContactedAt ? `spoke ${relativeDays(c.lastContactedAt)}` : `added ${formatDate(c.createdAt)}`}
        </p>
      </div>
    </ProgressLink>
  );
}

/* ------------------------------------------------------------------- page */

export default async function NetworkPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = one(sp.q)?.trim();
  const stage = one(sp.stage);
  const kind = one(sp.kind);
  const due = one(sp.due) === "1";
  const archived = one(sp.archived) === "1";

  const AND: Prisma.ContactWhereInput[] = [{ archived }];
  if (q) {
    AND.push({
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { company: { contains: q, mode: "insensitive" } },
        { role: { contains: q, mode: "insensitive" } },
        { location: { contains: q, mode: "insensitive" } },
        { notesText: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  if (stage && stage !== "all") AND.push({ stage: stage as ContactStage });
  if (kind && kind !== "all") AND.push({ kind: kind as ContactKind });
  if (due) AND.push(followUpDueWhere());

  const include = {
    jobs: { include: { job: { select: { id: true, title: true, fitScore: true } } } },
  } as const;

  const people = { kind: { not: "COMPANY" as const } };

  const [contacts, dueCount, overdueCount, liveCount, repliedCount, referredCount, totalCount, companyCount] =
    await Promise.all([
      prisma.contact.findMany({
        where: { AND },
        include,
        orderBy: [{ pinned: "desc" }, { nextFollowUpAt: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
      }),
      prisma.contact.count({ where: followUpDueWhere() }),
      prisma.contact.count({
        where: followUpOverdueWhere(),
      }),
      prisma.contact.count({ where: { archived: false, stage: { in: LIVE_STAGES }, ...people } }),
      prisma.contact.count({ where: { archived: false, stage: { in: ["REPLIED", "CALL_BOOKED"] } } }),
      prisma.contact.count({ where: { stage: "REFERRED" } }),
      prisma.contact.count({ where: { archived: false, ...people } }),
      prisma.contact.count({ where: { archived: false, kind: "COMPANY" } }),
    ]);

  /*
   * The follow-ups come out into their own section, and only when they have not
   * already filtered for them. This page answers one question first - who am I
   * keeping waiting - and a card for that person sitting eleventh in a list
   * sorted by date is not an answer.
   */
  const overdue = due ? [] : contacts.filter((c) => followUpDue(c));
  const notDue = due ? contacts : contacts.filter((c) => !followUpDue(c));
  /*
   * Companies get their own section. A company card is research waiting for a
   * name, not a conversation, and mixing the two made the list read as if they
   * owed a message to a building.
   */
  const rest = notDue.filter((c) => c.kind !== "COMPANY");
  const companies = notDue.filter((c) => c.kind === "COMPANY").sort(byTargetOrder(cityOrder(await getHome(prisma))));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Network</h1>
          <p className="mt-0.5 text-xs text-fg-faint">
            The people you talk to yourself, and the companies you mean to get into - what you found
            out, what you said, and what came of it. Nothing here sends anything.
          </p>
        </div>
        <AddContactDialog />
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Stat label="People" value={totalCount} hint="not archived" />
        <Stat
          label="Companies"
          value={companyCount}
          accent="text-orange-300"
          hint="to research and get into"
          href="/network?kind=COMPANY"
          active={kind === "COMPANY"}
        />
        <Stat
          label="Follow up"
          value={dueCount}
          accent={overdueCount > 0 ? "text-red-300" : dueCount > 0 ? "text-amber-300" : undefined}
          hint={overdueCount > 0 ? `${overdueCount} late` : dueCount > 0 ? "due today" : "nothing owed"}
          href="/network?due=1"
          active={due}
        />
        <Stat label="Live threads" value={liveCount} accent="text-sky-300" hint="not yet closed" />
        <Stat
          label="Replied"
          value={repliedCount}
          accent="text-purple-300"
          hint="the channel is working"
          href="/network?stage=REPLIED"
          active={stage === "REPLIED"}
        />
        <Stat
          label="Referrals"
          value={referredCount}
          accent="text-emerald-300"
          hint="doors opened"
          href="/network?stage=REFERRED"
          active={stage === "REFERRED"}
        />
      </div>

      <Suspense fallback={<Skeleton className="h-[52px] w-full" />}>
        <NetworkFilters total={contacts.length} />
      </Suspense>

      <StaleWhileLoading className="space-y-6">
        {contacts.length === 0 && (
          <EmptyState
            icon={<Users size={22} />}
            message={
              totalCount + companyCount === 0
                ? "Nobody here yet."
                : "Nobody matches these filters."
            }
            hint={
              totalCount + companyCount === 0
                ? "Add the first person you mean to speak to. An alumni ask replies at 40-55%; an application at 6-7%."
                : "Clear a filter, or look in the archive."
            }
            action={totalCount + companyCount === 0 ? <AddContactDialog /> : undefined}
          />
        )}

        {overdue.length > 0 && (
          <section className="space-y-2.5">
            <SectionTitle
              title="Follow up now"
              count={overdue.length}
              blurb="4-7 days apart, two or three times, then stop"
              accent="text-amber-300"
            />
            <div className="space-y-2">
              {overdue.map((c) => (
                <ContactCard key={c.id} c={c} />
              ))}
            </div>
          </section>
        )}

        {rest.length > 0 && (
          <section className="space-y-2.5">
            <SectionTitle
              title={due ? "Due a follow-up" : overdue.length > 0 ? "Everyone else" : "Your network"}
              count={rest.length}
              blurb={archived ? "archived threads" : undefined}
              accent="text-sky-300"
            />
            <div className="space-y-2">
              {rest.map((c) => (
                <ContactCard key={c.id} c={c} />
              ))}
            </div>
          </section>
        )}

        {companies.length > 0 && (
          <section className="space-y-2.5">
            <SectionTitle
              title="Companies to get into"
              count={companies.length}
              blurb="research first, then find the person inside"
              accent="text-orange-300"
            />
            <div className="space-y-2">
              {companies.map((c) => (
                <ContactCard key={c.id} c={c} />
              ))}
            </div>
          </section>
        )}
      </StaleWhileLoading>

      <p className="px-1 text-2xs leading-relaxed text-fg-faint">
        The method behind the stages is in <code className="text-fg-subtle">docs/outreach-playbook.md</code>
        {" "}- who to approach, what to say, and how often. Connect with no note, then message properly
        once they accept.
      </p>
    </div>
  );
}
