import { notFound } from "next/navigation";
import {
  ArrowLeft, ExternalLink, MapPin, Linkedin, Globe, FileSignature, Briefcase, Users,
  GraduationCap, IdCard, Archive, Target, BookOpenText,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { ProgressLink } from "@/components/navigation-progress";
import { Card, Panel, Chip, buttonClass } from "@/components/ui";
import { ResearchNotesLoader } from "@/components/notes-editor-loader";
import { ResearchLinks } from "@/components/research/research-links";
import {
  ResearchStatusSelect, ReadyByPanel, ResearchDetails, ResearchPinToggle, ResearchArchiveToggle,
  DeleteResearchButton,
} from "@/components/research/research-controls";
import { STATUS_META, KIND_META } from "@/lib/research";
import { formatDate, cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

function OutLink({
  href,
  icon,
  children,
}: {
  href: string | null;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex max-w-full items-center gap-1.5 truncate text-2xs text-fg-subtle transition hover:text-accent-soft"
    >
      {icon}
      <span className="truncate">{children}</span>
    </a>
  );
}

export default async function ResearchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const research = await prisma.research.findUnique({
    where: { id },
    include: {
      jobs: {
        include: {
          job: { select: { id: true, title: true, company: true, location: true, fitScore: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
      },
      contacts: {
        include: { contact: { select: { id: true, name: true, role: true, company: true } } },
        orderBy: { createdAt: "desc" },
      },
      certs: {
        include: { certification: { select: { id: true, name: true, code: true, provider: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!research) notFound();

  const status = STATUS_META[research.status];
  const kind = KIND_META[research.kind];

  /*
   * The same-company suggestions. A search that imports four Acme roles
   * should not leave them to find and link them one by one - they are listed
   * here, unlinked, one press each.
   */
  const company = research.company.trim();
  const [jobHits, contactHits] =
    company.length >= 2
      ? await Promise.all([
          prisma.job.findMany({
            where: {
              company: { contains: company, mode: "insensitive" },
              status: { not: "ARCHIVED" },
              id: { notIn: research.jobs.map((l) => l.jobId) },
            },
            select: { id: true, title: true, location: true, fitScore: true },
            orderBy: [{ fitScore: { sort: "desc", nulls: "last" } }],
            take: 20,
          }),
          prisma.contact.findMany({
            where: {
              company: { contains: company, mode: "insensitive" },
              archived: false,
              id: { notIn: research.contacts.map((l) => l.contactId) },
            },
            select: { id: true, name: true, role: true },
            take: 20,
          }),
        ])
      : [[], []];

  const links = research.jobs.length + research.contacts.length + research.certs.length;

  return (
    <div className="space-y-5">
      <ProgressLink
        href="/research"
        className="inline-flex items-center gap-1.5 text-xs text-fg-subtle transition hover:text-fg"
      >
        <ArrowLeft size={13} aria-hidden /> Back to research
      </ProgressLink>

      {/* ---------------- header ---------------- */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 gap-3.5">
            <span
              aria-hidden
              className="grid h-12 w-12 shrink-0 place-items-center rounded-panel bg-teal-500/10 text-teal-300"
            >
              <BookOpenText size={22} />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-fg">{research.title}</h1>
              {research.summary && (
                <p className="mt-0.5 max-w-2xl text-sm text-fg-subtle">{research.summary}</p>
              )}

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <Chip className={status.chip} title={status.hint}>
                  <span className={cn("h-1.5 w-1.5 rounded-full", status.dot)} aria-hidden />
                  {status.label}
                </Chip>
                <Chip className={kind.chip} title={kind.blurb}>
                  {kind.label}
                </Chip>
                {research.company && research.company !== research.title && (
                  <Chip className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">{research.company}</Chip>
                )}
                {research.location && (
                  <Chip className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">
                    <MapPin size={9} aria-hidden />
                    {research.location}
                  </Chip>
                )}
                {research.tags.map((t) => (
                  <Chip key={t} className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">
                    {t}
                  </Chip>
                ))}
                {research.archived && (
                  <Chip className="bg-neutral-600/15 text-neutral-400 ring-neutral-600/30">
                    <Archive size={9} aria-hidden /> Archived
                  </Chip>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                <OutLink href={research.websiteUrl} icon={<Globe size={11} aria-hidden />}>
                  Website
                </OutLink>
                <OutLink href={research.careersUrl} icon={<Briefcase size={11} aria-hidden />}>
                  Careers page
                </OutLink>
                <OutLink href={research.linkedinUrl} icon={<Linkedin size={11} aria-hidden />}>
                  LinkedIn
                </OutLink>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <ResearchPinToggle researchId={research.id} pinned={research.pinned} />
            <ResearchArchiveToggle researchId={research.id} archived={research.archived} />
            <DeleteResearchButton
              researchId={research.id}
              title={research.title}
              links={links}
              hasNotes={Boolean(research.notesText?.trim())}
            />
            {research.careersUrl || research.websiteUrl ? (
              <a
                href={(research.careersUrl ?? research.websiteUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("primary", "lg")}
              >
                Open their {research.careersUrl ? "careers page" : "website"}{" "}
                <ExternalLink size={14} aria-hidden />
              </a>
            ) : null}
          </div>
        </div>

        <p className="mt-3 text-2xs text-fg-faint">
          Started {formatDate(research.createdAt)} · updated {formatDate(research.updatedAt)}
        </p>
      </Card>

      {/* ---------------- body ---------------- */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <div>
            <h2 className="mb-2 flex items-center gap-2 px-1 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              <FileSignature size={13} aria-hidden /> The research
            </h2>
            <ResearchNotesLoader researchId={research.id} initialContent={research.notesJson} />
          </div>
        </div>

        <div className="space-y-5">
          <Panel title="How ready you are" icon={<Target size={13} aria-hidden />}>
            <ResearchStatusSelect researchId={research.id} status={research.status} />
            <div className="mt-4">
              <ReadyByPanel
                researchId={research.id}
                status={research.status}
                readyBy={research.readyBy?.toISOString() ?? null}
              />
            </div>
          </Panel>

          <Panel
            title="Jobs"
            icon={<Briefcase size={13} aria-hidden />}
            action={
              <span className="text-2xs text-fg-faint">
                {research.jobs.length === 0 ? "none yet" : `${research.jobs.length} linked`}
              </span>
            }
          >
            <ResearchLinks
              researchId={research.id}
              kind="job"
              items={research.jobs.map((l) => ({
                id: l.jobId,
                primary: l.job.title,
                secondary: [l.job.company, l.job.location].filter(Boolean).join(" · "),
                note: l.note,
                fitScore: l.job.fitScore,
              }))}
              suggestions={jobHits.map((j) => ({
                id: j.id,
                primary: j.title,
                secondary: j.location,
                fitScore: j.fitScore,
              }))}
            />
          </Panel>

          <Panel
            title="People"
            icon={<Users size={13} aria-hidden />}
            action={
              <span className="text-2xs text-fg-faint">
                {research.contacts.length === 0 ? "nobody yet" : `${research.contacts.length} linked`}
              </span>
            }
          >
            <ResearchLinks
              researchId={research.id}
              kind="contact"
              items={research.contacts.map((l) => ({
                id: l.contactId,
                primary: l.contact.name,
                secondary: [l.contact.role, l.contact.company].filter(Boolean).join(" · "),
                note: l.note,
              }))}
              suggestions={contactHits.map((c) => ({
                id: c.id,
                primary: c.name,
                secondary: c.role ?? "",
              }))}
            />
          </Panel>

          <Panel
            title="Certificates"
            icon={<GraduationCap size={13} aria-hidden />}
            action={
              <span className="text-2xs text-fg-faint">
                {research.certs.length === 0 ? "none yet" : `${research.certs.length} linked`}
              </span>
            }
          >
            <ResearchLinks
              researchId={research.id}
              kind="cert"
              items={research.certs.map((l) => ({
                id: l.certificationId,
                primary: l.certification.name,
                secondary: [l.certification.code, l.certification.provider].filter(Boolean).join(" · "),
                note: l.note,
              }))}
            />
          </Panel>

          <Panel title="Details" icon={<IdCard size={13} aria-hidden />}>
            <ResearchDetails
              researchId={research.id}
              research={{
                title: research.title,
                company: research.company,
                kind: research.kind,
                summary: research.summary,
                location: research.location,
                websiteUrl: research.websiteUrl,
                careersUrl: research.careersUrl,
                linkedinUrl: research.linkedinUrl,
                tags: research.tags,
              }}
            />
          </Panel>
        </div>
      </div>
    </div>
  );
}
