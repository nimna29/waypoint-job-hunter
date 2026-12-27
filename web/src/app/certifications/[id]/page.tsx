import { notFound } from "next/navigation";
import {
  ArrowLeft, ExternalLink, GraduationCap, Gift, FileSignature, Target, BarChart3,
  AlertTriangle, Briefcase, Clock, Archive, CheckCircle2, Route, BookOpenText,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { ProgressLink } from "@/components/navigation-progress";
import { Card, Panel, Chip, buttonClass } from "@/components/ui";
import { CertNotesLoader } from "@/components/notes-editor-loader";
import { DemandBar } from "@/components/certs/demand-bar";
import { LinkedResearch } from "@/components/research/linked-research";
import {
  CertStatusSelect, CertPlanPanel, CertPinToggle, CertArchiveToggle, DeleteCertButton,
} from "@/components/certs/cert-controls";
import {
  PHASE_META, TRACK_META, STATUS_META, LEVEL_LABEL, priceLabel, isFree, studyLabel,
  demandLabel, type DemandByTrack,
} from "@/lib/certs";
import { formatDate, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** A block of prose with a heading, rendered only when there is prose. */
function Section({
  title,
  icon,
  body,
  tone,
}: {
  title: string;
  icon: React.ReactNode;
  body: string | null;
  tone?: "warn";
}) {
  if (!body) return null;
  return (
    <div>
      <h2
        className={cn(
          "mb-1.5 flex items-center gap-2 px-1 text-2xs font-semibold uppercase tracking-[0.06em]",
          tone === "warn" ? "text-amber-300/80" : "text-fg-subtle",
        )}
      >
        {icon}
        {title}
      </h2>
      <p
        className={cn(
          "rounded-panel border px-4 py-3 text-sm leading-relaxed",
          tone === "warn"
            ? "border-amber-500/25 bg-amber-500/[0.04] text-fg-muted"
            : "border-line bg-surface text-fg-muted",
        )}
      >
        {body}
      </p>
    </div>
  );
}

export default async function CertificationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const cert = await prisma.certification.findUnique({
    where: { id },
    include: {
      research: {
        orderBy: { createdAt: "desc" },
        include: { research: { select: { id: true, title: true, kind: true, status: true } } },
      },
      mentions: {
        include: {
          job: { select: { id: true, title: true, company: true, fitScore: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 25,
      },
    },
  });
  if (!cert) notFound();

  const status = STATUS_META[cert.status];
  const track = TRACK_META[cert.track];
  const phase = PHASE_META[cert.phase];
  const free = isFree(cert);
  const study = studyLabel(cert.studyHours);
  const samples = (cert.demandSamples as { title: string; company?: string }[] | null) ?? [];

  return (
    <div className="space-y-5">
      <ProgressLink
        href="/certifications"
        className="inline-flex items-center gap-1.5 text-xs text-fg-subtle transition hover:text-fg"
      >
        <ArrowLeft size={13} aria-hidden /> Back to the plan
      </ProgressLink>

      {/* ---------------- header ---------------- */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 gap-3.5">
            <span
              aria-hidden
              className={cn(
                "grid h-12 w-12 shrink-0 place-items-center rounded-panel",
                free ? "bg-emerald-500/10 text-emerald-300" : "bg-white/[0.06] text-fg-muted",
              )}
            >
              {free ? <Gift size={22} /> : <GraduationCap size={22} />}
            </span>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-fg">{cert.name}</h1>
              <p className="mt-0.5 text-sm text-fg-subtle">
                {cert.provider}
                {cert.code ? ` · ${cert.code}` : ""}
                {study ? ` · ${study}` : ""}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <Chip className={status.chip}>
                  <span className={cn("h-1.5 w-1.5 rounded-full", status.dot)} aria-hidden />
                  {status.label}
                </Chip>
                <Chip className={track.chip} title={track.blurb}>
                  {track.label}
                </Chip>
                <Chip className={phase.chip} title={phase.blurb}>
                  {phase.label}
                </Chip>
                <Chip className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">
                  {LEVEL_LABEL[cert.level]}
                </Chip>
                <Chip
                  className={
                    free
                      ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25"
                      : "bg-zinc-500/10 text-fg-subtle ring-zinc-500/25"
                  }
                >
                  {priceLabel(cert.costGbp)}
                </Chip>
                {cert.validityYears === 0 && (
                  <Chip className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">Does not expire</Chip>
                )}
                {cert.validityYears ? (
                  <Chip className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">
                    Renews every {cert.validityYears} {cert.validityYears === 1 ? "year" : "years"}
                  </Chip>
                ) : null}
                {cert.archived && (
                  <Chip className="bg-neutral-600/15 text-neutral-400 ring-neutral-600/30">
                    <Archive size={9} aria-hidden /> Archived
                  </Chip>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <CertPinToggle certId={cert.id} pinned={cert.pinned} />
            <CertArchiveToggle certId={cert.id} archived={cert.archived} />
            <DeleteCertButton
              certId={cert.id}
              name={cert.name}
              fromFile={cert.fromFile}
              hasNotes={Boolean(cert.notesText?.trim())}
            />
            {cert.url ? (
              <a href={cert.url} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "lg")}>
                Open the exam page <ExternalLink size={14} aria-hidden />
              </a>
            ) : (
              <span className="rounded-control border border-dashed border-line px-3.5 py-2 text-xs text-fg-faint">
                No link
              </span>
            )}
          </div>
        </div>

        {cert.freeRoute && (
          <p className="mt-3.5 flex items-start gap-2 rounded-control border border-emerald-500/25 bg-emerald-500/[0.05] px-3 py-2 text-xs leading-relaxed text-emerald-200/90">
            <Route size={13} aria-hidden className="mt-0.5 shrink-0" />
            <span>
              <span className="font-medium">
                {free ? "Free route: " : "A way to pay less: "}
              </span>
              {cert.freeRoute}
            </span>
          </p>
        )}
      </Card>

      {/* ---------------- body ---------------- */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <Section
            title="Why this one, for you"
            icon={<Target size={13} aria-hidden />}
            body={cert.whyHim}
          />
          <Section
            title="What it proves"
            icon={<CheckCircle2 size={13} aria-hidden />}
            body={cert.whatItProves}
          />
          <Section
            title="What you already have towards it"
            icon={<Briefcase size={13} aria-hidden />}
            body={cert.bridge}
          />
          <Section
            title="The reason not to"
            icon={<AlertTriangle size={13} aria-hidden />}
            body={cert.watchOuts}
            tone="warn"
          />

          <div>
            <h2 className="mb-2 flex items-center gap-2 px-1 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              <FileSignature size={13} aria-hidden /> My notes
            </h2>
            <CertNotesLoader certId={cert.id} initialContent={cert.notesJson} />
          </div>
        </div>

        <div className="space-y-5">
          <Panel title="Where you are" icon={<Clock size={13} aria-hidden />}>
            <CertStatusSelect certId={cert.id} status={cert.status} />
            <div className="mt-4">
              <CertPlanPanel
                certId={cert.id}
                status={cert.status}
                targetDate={cert.targetDate?.toISOString() ?? null}
                bookedFor={cert.bookedFor?.toISOString() ?? null}
                passedAt={cert.passedAt?.toISOString() ?? null}
                costPaidGbp={cert.costPaidGbp}
                hoursDone={cert.hoursDone}
              />
            </div>
          </Panel>

          <Panel
            title="What employers ask for"
            icon={<BarChart3 size={13} aria-hidden />}
            action={
              cert.demandCheckedAt ? (
                <span className="text-2xs text-fg-faint">{formatDate(cert.demandCheckedAt)}</span>
              ) : undefined
            }
          >
            <DemandBar
              adverts={cert.demandAdverts}
              byTrack={cert.demandByTrack as DemandByTrack | null}
              countable={cert.demandCountable}
              showLabel={false}
            />
            <p className="mt-2 text-xs text-fg-muted">
              {demandLabel(cert.demandAdverts, cert.demandCountable)}
              {cert.demandCorpus > 0 && cert.demandCountable
                ? ` of ${cert.demandCorpus.toLocaleString("en-GB")} adverts scanned`
                : ""}
              .
            </p>

            {cert.demandCountable && cert.demandAdverts === 0 && (
              <p className="mt-2 text-2xs leading-relaxed text-fg-faint">
                That is a finding rather than a fault. Some skills are asked for constantly and certified
                rarely - AI is the clearest case. Do it for the syllabus and let a shipped project carry
                the proof.
              </p>
            )}

            {cert.mentions.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-line pt-3">
                <p className="text-2xs uppercase tracking-wide text-fg-faint">On your own board</p>
                {cert.mentions.slice(0, 6).map((m) => (
                  <ProgressLink
                    key={m.jobId}
                    href={`/jobs/${m.jobId}`}
                    className="block rounded-control px-2 py-1.5 transition hover:bg-white/[0.04]"
                  >
                    <span className="block truncate text-xs text-fg-muted">{m.job.title}</span>
                    <span className="block truncate text-2xs text-fg-faint">
                      {m.job.company}
                      {m.job.fitScore != null ? ` · fit ${m.job.fitScore.toFixed(1)}` : ""}
                    </span>
                  </ProgressLink>
                ))}
                {cert.mentions.length > 6 && (
                  <p className="px-2 text-2xs text-fg-faint">and {cert.mentions.length - 6} more</p>
                )}
              </div>
            )}

            {samples.length > 0 && cert.mentions.length === 0 && (
              <div className="mt-3 space-y-1 border-t border-line pt-3">
                <p className="text-2xs uppercase tracking-wide text-fg-faint">Adverts that named it</p>
                {samples.slice(0, 5).map((s, i) => (
                  <p key={i} className="truncate text-2xs text-fg-subtle">
                    {s.title}
                    {s.company ? ` · ${s.company}` : ""}
                  </p>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="The exam" icon={<GraduationCap size={13} aria-hidden />}>
            <dl className="space-y-2 text-xs">
              <div>
                <dt className="text-2xs uppercase tracking-wide text-fg-faint">Format</dt>
                <dd className="mt-0.5 leading-relaxed text-fg-muted">
                  {cert.examFormat ?? "Not recorded yet."}
                </dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-wide text-fg-faint">Price</dt>
                <dd className="mt-0.5 leading-relaxed text-fg-muted">
                  {priceLabel(cert.costGbp)}
                  {cert.costNote ? ` - ${cert.costNote}` : ""}
                </dd>
              </div>
              {cert.tags.length > 0 && (
                <div>
                  <dt className="text-2xs uppercase tracking-wide text-fg-faint">Tags</dt>
                  <dd className="mt-1 flex flex-wrap gap-1">
                    {cert.tags.map((t) => (
                      <Chip key={t} className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">
                        {t}
                      </Chip>
                    ))}
                  </dd>
                </div>
              )}
            </dl>
          </Panel>

          <Panel
            title="Research"
            icon={<BookOpenText size={13} aria-hidden />}
            action={
              <span className="text-2xs text-fg-faint">
                {cert.research.length === 0 ? "none yet" : `${cert.research.length} linked`}
              </span>
            }
          >
            <LinkedResearch
              kind="cert"
              targetId={cert.id}
              defaultTitle={cert.name}
              items={cert.research.map((l) => ({
                researchId: l.researchId,
                title: l.research.title,
                kind: l.research.kind,
                status: l.research.status,
                note: l.note,
              }))}
            />
          </Panel>

          <Panel title="When it is passed" icon={<CheckCircle2 size={13} aria-hidden />}>
            <ul className="space-y-1 text-2xs leading-relaxed text-fg-faint">
              <li>Add it to the CERTIFICATION BANK in <code className="text-fg-subtle">profile/master-cv.md</code>.</li>
              <li>Rebuild the general CV: <code className="text-fg-subtle">npm run cv:build</code>.</li>
              <li>Re-run the ATS score on the jobs that asked for it - the missing term should be gone.</li>
              <li>Update the portfolio site, and put the credential link on LinkedIn.</li>
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
