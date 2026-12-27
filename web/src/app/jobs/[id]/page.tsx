import { ProgressLink } from "@/components/navigation-progress";
import { notFound } from "next/navigation";
import {
  ArrowLeft, ExternalLink, MapPin, Building2, CalendarDays, Banknote,
  ShieldAlert, Stamp, Clock, Target, ThumbsUp, ThumbsDown, Flag, Quote, FileSignature, Mail,
  Car, FileWarning, Paperclip, History, Mic, Users, BookOpenText,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { renderMarkdown } from "@/lib/markdown";
import { Card, Panel, Chip, FitScore, WorkModeChip, LinkCheckChip, buttonClass } from "@/components/ui";
import { DeleteJobButton } from "@/components/delete-job";
import { CopyJobButton } from "@/components/copy-job-button";
import { DocDownloadButtons } from "@/components/doc-download-buttons";
import { isMarkedCopy } from "@/lib/job-docs";
import {
  StatusSelect, PinToggle, DescriptionPanel, AttachmentsPanel, AssignmentPanel, MoveTrackButton,
} from "@/components/job-controls";
import { NotesEditorLoader } from "@/components/notes-editor-loader";
import { JobContacts } from "@/components/contacts/job-contacts";
import { LinkedResearch } from "@/components/research/linked-research";
import { JobPrepPanel } from "@/components/practice/job-prep-panel";
import { jobCardsWhere, jobDecksWhere, pinnedDecksFirst } from "@/lib/practice/decks";
import { DocumentPanel } from "@/components/document-panel";
import { AtsPanel, type AtsScoreRow } from "@/components/ats-panel";
import { JobChatButton } from "@/components/chat/job-chat";
import { listProviders } from "@/lib/llm/providers";
import type { AtsReport } from "@/lib/ats/score";
import {
  EMPLOYMENT_META, CATEGORY_META, BUCKET_META, fitBand,
  LINK_CHECK_META, DRIVING_META, needsPdf,
} from "@/lib/constants";
import { formatDate, formatDateTime, formatDay, formatSalary, relativeDays, cn } from "@/lib/utils";
import { TRACK_META, fitDimensionsFor } from "@/lib/track";
import { countryName } from "@/lib/countries";
import { getHome, homeBucketMeta } from "@/lib/home";
import type { JobCategory, JobTrack } from "@prisma/client";
import { ReadPostingButton } from "@/components/read-posting-button";

export const dynamic = "force-dynamic";

/* ---------------------------------------------------------------- fit panel */

function FitPanel({
  score, verdict, breakdown, rationale, strengths, gaps, redFlags, keywords, provisional, scoredAt,
  track,
  category,
}: {
  /** The dimensions are the same six keys on both sides, labelled for the side. */
  track: JobTrack;
  /** Other work on Jobs Abroad is labelled as Other work (track.ts scoreSide). */
  category: JobCategory;
  score: number | null;
  verdict: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  breakdown: any;
  rationale: string | null;
  strengths: string[];
  gaps: string[];
  redFlags: string[];
  keywords: string[];
  provisional: boolean;
  scoredAt: Date | null;
}) {
  const band = fitBand(score);

  if (score == null) {
    return (
      <Panel title="Hiring manager assessment" icon={<Target size={13} aria-hidden />}>
        <p className="text-xs leading-relaxed text-fg-subtle">
          Not scored yet. Paste the job description below, then ask Claude Code:
        </p>
        <code className="mt-2 block rounded-control bg-surface-2 px-2.5 py-1.5 text-xs text-accent-soft">
          score this job
        </code>
        <p className="mt-2 text-xs leading-relaxed text-fg-subtle">
          Or press <span className="text-fg">Ask AI</span> at the top and choose{" "}
          <span className="text-fg">Score this job</span> - the reply can be applied here.
        </p>
      </Panel>
    );
  }

  return (
    <Panel
      title="Hiring manager assessment"
      icon={<Target size={13} aria-hidden />}
      action={<FitScore score={score} provisional={provisional} />}
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Chip className={band.chip}>{verdict ?? band.label}</Chip>
          {provisional && (
            <span className="text-2xs text-amber-400">
              provisional - scored without the full description
            </span>
          )}
          {scoredAt && (
            <span className="ml-auto text-2xs text-fg-faint">{formatDate(scoredAt)}</span>
          )}
        </div>

        {/* dimension bars */}
        {breakdown && (
          <div className="space-y-2">
            {fitDimensionsFor(track, category).map((d) => {
              const item = breakdown[d.key];
              if (!item) return null;
              const pct = Math.max(0, Math.min(10, item.score)) * 10;
              return (
                <div key={d.key} title={item.note}>
                  <div className="flex items-baseline justify-between text-2xs">
                    <span className="text-fg-subtle">
                      {d.label}
                      <span className="ml-1 text-fg-faint">{Math.round(d.weight * 100)}%</span>
                    </span>
                    <span className="tabular-nums text-fg-muted">{item.score}/10</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/5">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        item.score >= 8 ? "bg-emerald-400/80"
                          : item.score >= 6 ? "bg-lime-400/80"
                          : item.score >= 4 ? "bg-amber-400/80"
                          : "bg-red-400/80",
                      )}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {item.note && (
                    <p className="mt-1 text-2xs leading-snug text-fg-faint">{item.note}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {rationale && (
          <div className="rounded-lg border-l-2 border-sky-500/50 bg-sky-500/5 px-3 py-2.5">
            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-fg-muted">
              <Quote size={11} className="mt-1 shrink-0 text-sky-400/70" />
              <span className="italic">{rationale}</span>
            </p>
          </div>
        )}

        {strengths.length > 0 && (
          <div>
            <h4 className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-emerald-400">
              <ThumbsUp size={11} /> Strengths
            </h4>
            <ul className="mt-1.5 space-y-1">
              {strengths.map((s, i) => (
                <li key={i} className="flex gap-1.5 text-xs leading-snug text-fg-subtle">
                  <span className="text-emerald-500/60">•</span> {s}
                </li>
              ))}
            </ul>
          </div>
        )}

        {gaps.length > 0 && (
          <div>
            <h4 className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-amber-400">
              <ThumbsDown size={11} /> Gaps
            </h4>
            <ul className="mt-1.5 space-y-1">
              {gaps.map((s, i) => (
                <li key={i} className="flex gap-1.5 text-xs leading-snug text-fg-subtle">
                  <span className="text-amber-500/60">•</span> {s}
                </li>
              ))}
            </ul>
          </div>
        )}

        {redFlags.length > 0 && (
          <div>
            <h4 className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-red-400">
              <Flag size={11} /> Red flags
            </h4>
            <ul className="mt-1.5 space-y-1">
              {redFlags.map((s, i) => (
                <li key={i} className="flex gap-1.5 text-xs leading-snug text-fg-subtle">
                  <span className="text-red-500/60">•</span> {s}
                </li>
              ))}
            </ul>
          </div>
        )}

        {keywords.length > 0 && (
          <div>
            <h4 className="text-2xs font-medium uppercase tracking-wide text-fg-subtle">
              Keywords to mirror in the CV
            </h4>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {keywords.map((k, i) => (
                <Chip key={i} className="bg-white/5 text-fg-subtle ring-white/10">{k}</Chip>
              ))}
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

/* --------------------------------------------------------------------- page */

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const homeSettings = getHome(prisma);
  const job = await prisma.job.findUnique({
    where: { id },
    include: {
      /* Never select `data` here. It is the PDF's bytes, and a server component
         hands whatever it selects to the client as part of the RSC payload -
         two uploaded PDFs was enough to blow the serialiser's stack and kill
         the response mid-pipe ("failed to pipe response", RangeError). The
         panel only ever needs the metadata; the bytes are fetched on demand
         from /api/attachments/<id>. */
      attachments: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          kind: true,
          filename: true,
          mimeType: true,
          size: true,
          extractedText: true,
          createdAt: true,
        },
      },
      documents: { orderBy: { updatedAt: "desc" } },
      /* Newest first, so the CV built most recently is the one shown. */
      atsScores: { orderBy: { updatedAt: "desc" } },
      activities: { orderBy: { createdAt: "desc" }, take: 40 },
      /* Interview prep written for this employer - the questions they have to
         answer out loud, drilled in the same runner as the standing decks. */
      practiceDecks: {
        include: { _count: { select: { cards: { where: { archived: false } } } } },
      },
      /* The dossiers on this employer or this interview. Titles only - the
         research itself is read on its own page. */
      research: {
        orderBy: { createdAt: "desc" },
        include: { research: { select: { id: true, title: true, kind: true, status: true } } },
      },
      /* The people they know inside this employer, or who told them about the
         role. Only the fields the panel renders - the notes on a contact can
         run to thousands of words and none of them belong in this payload. */
      contacts: {
        orderBy: { createdAt: "desc" },
        include: {
          contact: {
            select: { id: true, name: true, role: true, company: true, stage: true, kind: true },
          },
        },
      },
      searchRun: true,
    },
  });

  if (!job) notFound();
  const home = await homeSettings;

  /* The interview decks for this job: written for it, or linked here by hand
     (lib/practice/decks.ts). Pinned first. */
  const prepDecks = pinnedDecksFirst(
    await prisma.practiceDeck.findMany({
      where: jobDecksWhere(job.id),
      orderBy: [{ order: "asc" }, { title: "asc" }],
      select: {
        id: true,
        slug: true,
        title: true,
        track: true,
        jobId: true,
        pinnedAt: true,
        _count: { select: { cards: { where: { archived: false } } } },
      },
    }),
  ).filter((d) => d._count.cards > 0);
  const prepTotal = await prisma.practiceCard.count({ where: jobCardsWhere(job.id) });

  /* The AI connections, for the Ask AI panel. Public shape only - no key. */
  const providers = await listProviders();

  /* The extracted text of a long PDF is another payload that the panel does not
     need - it only shows whether there is any. */
  const attachments = job.attachments.map(({ extractedText, ...a }) => ({
    ...a,
    hasText: Boolean(extractedText),
  }));

  /* Json and Date do not survive the RSC boundary as themselves - the report is
     cast back to its own type and the timestamp is sent as a string. */
  const atsScores: AtsScoreRow[] = job.atsScores.map((a) => ({
    id: a.id,
    filename: a.filename,
    score: a.score,
    band: a.band,
    updatedAt: a.updatedAt.toISOString(),
    report: a.report as unknown as AtsReport,
  }));

  /* The generated Word files, for the download buttons in the header. Uploaded
     job-description PDFs and screenshots stay under Files where they belong. */
  const generatedDocs = job.attachments.filter(
    (a) => a.kind === "TAILORED_CV" || a.kind === "COVER_LETTER",
  );
  /* The ATS score of the CV that would actually be sent, matched on filename so
     that a rebuild does not carry the previous build's number. */
  const sendableCv = generatedDocs.find(
    (a) => a.kind === "TAILORED_CV" && !isMarkedCopy(a.filename),
  );
  const headerAts = sendableCv
    ? job.atsScores.find((a) => a.filename === sendableCv.filename)
    : undefined;

  const descHtml = renderMarkdown(job.description);

  return (
    /* @container: the body grid below follows this page's own width, which the
       Ask AI panel narrows, rather than the window's. */
    <div className="@container space-y-5">
      {/* The board remembers the filters it was left on, so this goes back to
          the view they came from rather than to a reset board. */}
      <ProgressLink
        href={job.track === "ABROAD" ? "/abroad" : "/"}
        className="inline-flex h-7 items-center gap-1.5 rounded-control px-1 text-xs text-fg-subtle transition hover:text-fg"
      >
        <ArrowLeft size={13} aria-hidden /> {job.track === "ABROAD" ? "Back to Jobs Abroad" : "Back to dashboard"}
      </ProgressLink>

      {/* ---------------- header ---------------- */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          {/* A 24rem basis, so on a narrow page (a tablet, or beside the Ask AI
              panel) the buttons drop under the title instead of squeezing it
              into a column three words wide. */}
          <div className="min-w-0 flex-[1_1_24rem]">
            {/*
              The title comes first.
              It used to sit under a row of up to eight chips - bucket, category,
              employment type, work mode, clearance, licence, link check, visa -
              so the first thing read on a job page was "Scotland Software
              Engineering Full-time Hybrid" and the job's own name came fourth.
              The classification chips are still here, one line below, where they
              answer a question rather than delay one.
            */}
            <h1 className="text-2xl font-semibold leading-tight tracking-tight text-fg">
              {job.title}
            </h1>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-fg-muted">
              <span className="flex items-center gap-1.5">
                <Building2 size={13} className="text-fg-faint" aria-hidden />
                {job.companyUrl ? (
                  <a
                    href={job.companyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline-offset-2 hover:text-accent-soft hover:underline"
                  >
                    {job.company}
                  </a>
                ) : (
                  job.company
                )}
              </span>
              <span className="flex items-center gap-1.5">
                <MapPin size={13} className="text-fg-faint" aria-hidden /> {job.location}
              </span>
              <span className="flex items-center gap-1.5">
                <Banknote size={13} className="text-fg-faint" aria-hidden /> {formatSalary(job)}
              </span>
              <span className="flex items-center gap-1.5" title={formatDate(job.postedAt)}>
                <CalendarDays size={13} className="text-fg-faint" aria-hidden /> Posted{" "}
                {relativeDays(job.postedAt)}
              </span>
              {job.closingAt && (
                <span className="flex items-center gap-1.5 font-medium text-amber-300">
                  <Clock size={13} aria-hidden /> Closes {formatDay(job.closingAt)}
                </span>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {/* Only off the IT side - IT is the default and needs no label. */}
              {job.track !== "IT" && (
                <Chip className={TRACK_META[job.track].chip}>{TRACK_META[job.track].label}</Chip>
              )}
              {/* Jobs Abroad: the permit the job would be done on - the reason
                  it is on that board at all. */}
              {job.visaRoute && (
                <Chip className="bg-emerald-500/15 text-emerald-200 ring-emerald-500/30">
                  <Stamp size={11} aria-hidden /> {job.visaRoute}
                </Chip>
              )}
              {/* Jobs Abroad has a table per country (Settings > Countries), so
                  its chip names the country rather than the old region bucket. */}
              <Chip className={cn("bg-white/5 ring-white/10", BUCKET_META[job.bucket].accent)}>
                {job.track === "ABROAD" ? countryName(job.countryCode) : homeBucketMeta(home)[job.bucket].label}
              </Chip>
              <Chip className="bg-white/5 text-fg-subtle ring-white/10">
                {CATEGORY_META[job.category]}
              </Chip>
              <Chip className="bg-white/5 text-fg-subtle ring-white/10">
                {EMPLOYMENT_META[job.employmentType]}
              </Chip>
              <WorkModeChip mode={job.workMode} />
              {job.requiresSecurityClearance && (
                <Chip className="bg-red-500/15 text-red-200 ring-red-500/40">
                  <ShieldAlert size={11} aria-hidden /> Clearance required - not eligible
                </Chip>
              )}
              {DRIVING_META[job.drivingLicence] && (
                <Chip className={DRIVING_META[job.drivingLicence]!.chip}>
                  <Car size={11} aria-hidden /> {DRIVING_META[job.drivingLicence]!.label}
                </Chip>
              )}
              <LinkCheckChip
                check={job.linkCheck}
                note={job.linkCheckNote}
                description={job.description}
                size="md"
              />
              {job.visaSponsorship !== "UNKNOWN" && (
                <Chip
                  className={
                    job.visaSponsorship === "AVAILABLE"
                      ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30"
                      : "bg-orange-500/15 text-orange-300 ring-orange-500/30"
                  }
                >
                  <Stamp size={11} aria-hidden />
                  {job.visaSponsorship === "AVAILABLE" ? "Sponsors visas" : "No sponsorship"}
                </Chip>
              )}
            </div>
          </div>

          {/* One primary action - opening the posting - and the rest quiet
              beside it, in the order they get used. */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <PinToggle jobId={job.id} pinned={job.pinned} />
            {/* IT and Other swap with one press. A job abroad is defined by its
                country, so it is never moved onto a UK board by a button. */}
            {job.track !== "ABROAD" && <MoveTrackButton jobId={job.id} track={job.track} />}
            <CopyJobButton title={job.title} company={job.company} variant="button" />
            <DeleteJobButton
              jobId={job.id}
              title={job.title}
              company={job.company}
              variant="button"
              attachmentCount={job.attachments.length}
              documentCount={job.documents.length}
              hasNotes={Boolean(job.notesText?.trim())}
              redirectTo="/"
            />
            {/* A chat about this job, with the job already in its context. */}
            <JobChatButton
              jobId={job.id}
              jobLabel={job.company ? `${job.title} - ${job.company}` : job.title}
              providers={providers}
            />
            {job.applyUrl ? (
              <a
                href={job.applyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("primary", "lg")}
              >
                Open job post <ExternalLink size={14} aria-hidden />
              </a>
            ) : (
              <span className="rounded-control border border-dashed border-line px-3.5 py-2 text-xs text-fg-faint">
                No link saved
              </span>
            )}
          </div>
        </div>

        {/* The two files they attach to the application, next to the link they
            opens to attach them. They were only under Files before, several
            screens down and mixed in with every superseded build. */}
        {generatedDocs.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3.5">
            <span className="mr-1 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              Ready to send
            </span>
            <DocDownloadButtons
              docs={generatedDocs}
              atsScore={headerAts ? { score: headerAts.score, band: headerAts.band } : null}
            />
          </div>
        )}

        <p className="mt-3 truncate text-2xs text-fg-faint" title={job.applyUrl ?? ""}>
          {job.source}
          {job.applyUrl ? ` · ${job.applyUrl}` : " · added by hand, no link"}
        </p>
      </Card>

      {/* ---- the link could not be read: say so, and say what to do ---- */}
      {needsPdf(job) && (
        <Card className="border-orange-500/40 bg-orange-500/[0.05] p-4">
          <div role="status" className="flex items-start gap-3">
            <FileWarning size={16} className="mt-0.5 shrink-0 text-orange-400" aria-hidden />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-orange-200">
                {LINK_CHECK_META[job.linkCheck].label}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                {job.linkCheckNote ?? LINK_CHECK_META[job.linkCheck].hint}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">
                Open the posting, print or save the page as a PDF, then drop it into{" "}
                <span className="text-fg">Files</span> on the right. The text is extracted
                automatically - then ask Claude Code to <code className="text-sky-300">score this job</code>.
              </p>
              {job.linkCheckedAt && (
                <p className="mt-1 text-2xs text-fg-faint">
                  Last checked {formatDateTime(job.linkCheckedAt)}
                </p>
              )}
              {job.applyUrl && <ReadPostingButton jobId={job.id} />}
            </div>
          </div>
        </Card>
      )}

      {/* ---------------- body ---------------- */}
      <div className="grid gap-5 @4xl:grid-cols-[minmax(0,1fr)_360px]">
        {/* left column */}
        <div className="min-w-0 space-y-5">
          <DescriptionPanel jobId={job.id} description={job.description} html={descHtml} />

          <div>
            <h2 className="mb-2 flex items-center gap-2 px-1 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              <FileSignature size={13} aria-hidden /> My notes
            </h2>
            <NotesEditorLoader jobId={job.id} initialContent={job.notesJson} />
          </div>

          <Panel
            title="Application text"
            icon={<Mail size={13} aria-hidden />}
            action={
              <span className="text-2xs text-fg-faint">
                written in your voice - copy straight into Word
              </span>
            }
          >
            <DocumentPanel documents={job.documents} />
          </Panel>
        </div>

        {/* right column */}
        <div className="space-y-5">
          <Panel title="Application status" icon={<Target size={13} aria-hidden />}>
            <StatusSelect jobId={job.id} status={job.status} />
            {/* The task an employer set after applying. Directly under the
                status, because that is the order the two things happen in. */}
            <div className="mt-3">
              <AssignmentPanel
                jobId={job.id}
                hasAssignment={job.hasAssignment}
                assignmentNote={job.assignmentNote}
                assignmentDueAt={job.assignmentDueAt?.toISOString() ?? null}
                assignmentDoneAt={job.assignmentDoneAt?.toISOString() ?? null}
              />
            </div>
            <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-xs">
              <div className="flex justify-between">
                <dt className="text-fg-faint">Found</dt>
                <dd className="text-fg-subtle">{formatDate(job.discoveredAt)}</dd>
              </div>
              {job.appliedAt && (
                <div className="flex justify-between">
                  <dt className="text-fg-faint">Applied</dt>
                  <dd className="text-fg-subtle">{formatDate(job.appliedAt)}</dd>
                </div>
              )}
              {job.searchRun && (
                <div className="flex justify-between gap-2">
                  <dt className="shrink-0 text-fg-faint">Search</dt>
                  <dd className="truncate text-right text-fg-subtle" title={job.searchRun.label}>
                    {job.searchRun.label}
                  </dd>
                </div>
              )}
            </dl>
          </Panel>

          <FitPanel
            score={job.fitScore}
            verdict={job.fitVerdict}
            breakdown={job.fitBreakdown}
            rationale={job.fitRationale}
            strengths={job.strengths}
            gaps={job.gaps}
            redFlags={job.redFlags}
            keywords={job.keywordsToMirror}
            provisional={job.provisional}
            scoredAt={job.scoredAt}
            track={job.track}
            category={job.category}
          />

          <AtsPanel jobId={job.id} scores={atsScores} />

          <Panel title="Interview prep" icon={<Mic size={13} aria-hidden />}>
            <JobPrepPanel
              jobId={job.id}
              decks={prepDecks.map((deck) => ({
                id: deck.id,
                slug: deck.slug,
                title: deck.title,
                count: deck._count.cards,
                track: deck.track === "INTERVIEW" ? "interview" : "general",
                pinned: deck.pinnedAt !== null,
                linked: deck.jobId !== job.id,
              }))}
              total={prepTotal}
            />
          </Panel>

          {/* Who they know inside this. Above Files on purpose: a name is worth
              more than a document, and this is the panel that turns an
              application into a referral. */}
          <Panel
            title="From your network"
            icon={<Users size={13} aria-hidden />}
            action={
              <span className="text-2xs text-fg-faint">
                {job.contacts.length === 0 ? "nobody yet" : `${job.contacts.length} linked`}
              </span>
            }
          >
            <JobContacts
              jobId={job.id}
              company={job.company}
              contacts={job.contacts.map((l) => ({
                contactId: l.contactId,
                name: l.contact.name,
                role: l.contact.role,
                company: l.contact.company,
                stage: l.contact.stage,
                kind: l.contact.kind,
                note: l.note,
              }))}
            />
          </Panel>

          {/* The dossier on this employer, or on this interview - one press away
              on the night before, which is when it gets read. */}
          <Panel
            title="Research"
            icon={<BookOpenText size={13} aria-hidden />}
            action={
              <span className="text-2xs text-fg-faint">
                {job.research.length === 0 ? "none yet" : `${job.research.length} linked`}
              </span>
            }
          >
            <LinkedResearch
              kind="job"
              targetId={job.id}
              company={job.company}
              defaultTitle={job.company ? `${job.company} - ${job.title}` : job.title}
              items={job.research.map((l) => ({
                researchId: l.researchId,
                title: l.research.title,
                kind: l.research.kind,
                status: l.research.status,
                note: l.note,
              }))}
            />
          </Panel>

          <Panel title="Files" icon={<Paperclip size={13} aria-hidden />}>
            <AttachmentsPanel jobId={job.id} attachments={attachments} />
          </Panel>

          <Panel title="Activity" icon={<History size={13} aria-hidden />}>
            <ol className="space-y-2.5">
              {job.activities.map((a) => (
                <li key={a.id} className="flex gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-line-2" aria-hidden />
                  <div className="min-w-0">
                    <p className="text-xs leading-snug text-fg-muted">{a.message}</p>
                    <p className="text-2xs text-fg-faint">{formatDateTime(a.createdAt)}</p>
                  </div>
                </li>
              ))}
              {job.activities.length === 0 && (
                <li className="text-xs text-fg-faint">Nothing yet.</li>
              )}
            </ol>
          </Panel>
        </div>
      </div>
    </div>
  );
}
