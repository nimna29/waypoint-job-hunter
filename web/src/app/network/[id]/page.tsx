import { notFound } from "next/navigation";
import {
  ArrowLeft, ExternalLink, Mail, Phone, MapPin, Building2, Linkedin, Globe,
  FileSignature, Briefcase, MessageSquare, IdCard, Archive, BookOpenText,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { ProgressLink } from "@/components/navigation-progress";
import { Card, Panel, Chip, buttonClass } from "@/components/ui";
import { ContactNotesLoader } from "@/components/notes-editor-loader";
import { ContactJobs } from "@/components/contacts/contact-jobs";
import { LinkedResearch } from "@/components/research/linked-research";
import {
  StageSelect, FollowUpPanel, ContactDetails, ContactPinToggle, ContactArchiveToggle,
  DeleteContactButton,
} from "@/components/contacts/contact-controls";
import { STAGE_META, KIND_META, CHANNEL_META, initials } from "@/lib/contacts";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** An external link that is only rendered when there is something behind it. */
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

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const contact = await prisma.contact.findUnique({
    where: { id },
    include: {
      research: {
        orderBy: { createdAt: "desc" },
        include: { research: { select: { id: true, title: true, kind: true, status: true } } },
      },
      jobs: {
        include: {
          job: { select: { id: true, title: true, company: true, fitScore: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!contact) notFound();

  const stage = STAGE_META[contact.stage];
  const kind = KIND_META[contact.kind];
  const isCompany = contact.kind === "COMPANY";

  const linkedJobs = contact.jobs.map((l) => ({
    jobId: l.jobId,
    note: l.note,
    title: l.job.title,
    company: l.job.company,
    fitScore: l.job.fitScore,
  }));

  return (
    <div className="space-y-5">
      <ProgressLink
        href="/network"
        className="inline-flex items-center gap-1.5 text-xs text-fg-subtle transition hover:text-fg"
      >
        <ArrowLeft size={13} aria-hidden /> Back to the network
      </ProgressLink>

      {/* ---------------- header ---------------- */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 gap-3.5">
            <span
              aria-hidden
              className={
                isCompany
                  ? "grid h-12 w-12 shrink-0 place-items-center rounded-panel bg-orange-500/10 text-orange-300"
                  : "grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/[0.06] text-sm font-semibold text-fg-muted"
              }
            >
              {isCompany ? <Building2 size={22} /> : initials(contact.name)}
            </span>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-fg">{contact.name}</h1>
              <p className="mt-0.5 text-sm text-fg-subtle">
                {isCompany
                  ? (contact.role ?? "A company to get into")
                  : `${contact.role ?? "role unknown"}${contact.company ? ` at ${contact.company}` : ""}`}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <Chip className={stage.chip} title={stage.hint}>
                  <span className={`h-1.5 w-1.5 rounded-full ${stage.dot}`} aria-hidden />
                  {stage.label}
                </Chip>
                <Chip className={kind.chip} title={kind.blurb}>
                  {kind.label}
                </Chip>
                <Chip className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">
                  <MessageSquare size={9} aria-hidden />
                  {CHANNEL_META[contact.channel]}
                </Chip>
                {contact.location && (
                  <Chip className="bg-zinc-500/10 text-fg-subtle ring-zinc-500/25">
                    <MapPin size={9} aria-hidden />
                    {contact.location}
                  </Chip>
                )}
                {contact.archived && (
                  <Chip className="bg-neutral-600/15 text-neutral-400 ring-neutral-600/30">
                    <Archive size={9} aria-hidden /> Archived
                  </Chip>
                )}
              </div>

              {/* Everything that opens in another tab, on one line - this is the
                  row they actually use while researching somebody. */}
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                <OutLink href={contact.profileUrl} icon={<Linkedin size={11} aria-hidden />}>
                  Their LinkedIn
                </OutLink>
                <OutLink href={contact.companyLinkedin} icon={<Building2 size={11} aria-hidden />}>
                  {isCompany ? "On LinkedIn" : `${contact.company || "Company"} on LinkedIn`}
                </OutLink>
                <OutLink href={contact.companyUrl} icon={<Globe size={11} aria-hidden />}>
                  Company website
                </OutLink>
                <OutLink href={contact.email ? `mailto:${contact.email}` : null} icon={<Mail size={11} aria-hidden />}>
                  {contact.email}
                </OutLink>
                <OutLink href={contact.phone ? `tel:${contact.phone}` : null} icon={<Phone size={11} aria-hidden />}>
                  {contact.phone}
                </OutLink>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <ContactPinToggle contactId={contact.id} pinned={contact.pinned} />
            <ContactArchiveToggle contactId={contact.id} archived={contact.archived} />
            <DeleteContactButton
              contactId={contact.id}
              name={contact.name}
              company={contact.company}
              jobCount={contact.jobs.length}
              hasNotes={Boolean(contact.notesText?.trim())}
            />
            {isCompany && (contact.companyUrl || contact.companyLinkedin) ? (
              <a
                href={(contact.companyUrl ?? contact.companyLinkedin)!}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("primary", "lg")}
              >
                Open their {contact.companyUrl ? "website" : "LinkedIn"} <ExternalLink size={14} aria-hidden />
              </a>
            ) : contact.profileUrl ? (
              <a
                href={contact.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass("primary", "lg")}
              >
                Open their profile <ExternalLink size={14} aria-hidden />
              </a>
            ) : (
              <span className="rounded-control border border-dashed border-line px-3.5 py-2 text-xs text-fg-faint">
                No profile link
              </span>
            )}
          </div>
        </div>

        <p className="mt-3 text-2xs text-fg-faint">
          Added {formatDate(contact.createdAt)}
          {contact.firstContactedAt ? ` · first spoke ${formatDate(contact.firstContactedAt)}` : ""}
          {" · "}
          every message is one you send yourself, from your own account
        </p>
      </Card>

      {/* ---------------- body ---------------- */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <div>
            <h2 className="mb-2 flex items-center gap-2 px-1 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              <FileSignature size={13} aria-hidden /> My notes
            </h2>
            <ContactNotesLoader contactId={contact.id} initialContent={contact.notesJson} />
          </div>
        </div>

        <div className="space-y-5">
          <Panel title="The conversation" icon={<MessageSquare size={13} aria-hidden />}>
            <StageSelect contactId={contact.id} stage={contact.stage} />
            <div className="mt-4">
              <FollowUpPanel
                contactId={contact.id}
                stage={contact.stage}
                archived={contact.archived}
                lastContactedAt={contact.lastContactedAt?.toISOString() ?? null}
                nextFollowUpAt={contact.nextFollowUpAt?.toISOString() ?? null}
                messagesSent={contact.messagesSent}
              />
            </div>
          </Panel>

          <Panel
            title={isCompany ? "Jobs at this company" : "Jobs from this person"}
            icon={<Briefcase size={13} aria-hidden />}
            action={
              <span className="text-2xs text-fg-faint">
                {contact.jobs.length === 0 ? "none yet" : `${contact.jobs.length} linked`}
              </span>
            }
          >
            <ContactJobs contactId={contact.id} jobs={linkedJobs} />
          </Panel>

          <Panel
            title="Research"
            icon={<BookOpenText size={13} aria-hidden />}
            action={
              <span className="text-2xs text-fg-faint">
                {contact.research.length === 0 ? "none yet" : `${contact.research.length} linked`}
              </span>
            }
          >
            <LinkedResearch
              kind="contact"
              targetId={contact.id}
              company={contact.company}
              defaultTitle={contact.company || contact.name}
              items={contact.research.map((l) => ({
                researchId: l.researchId,
                title: l.research.title,
                kind: l.research.kind,
                status: l.research.status,
                note: l.note,
              }))}
            />
          </Panel>

          <Panel title="Details" icon={<IdCard size={13} aria-hidden />}>
            <ContactDetails
              contactId={contact.id}
              contact={{
                role: contact.role,
                company: contact.company,
                location: contact.location,
                kind: contact.kind,
                channel: contact.channel,
                profileUrl: contact.profileUrl,
                email: contact.email,
                phone: contact.phone,
                companyUrl: contact.companyUrl,
                companyLinkedin: contact.companyLinkedin,
              }}
            />
          </Panel>

          <Panel title="What works" icon={<MessageSquare size={13} aria-hidden />}>
            <p className="text-2xs leading-relaxed text-fg-subtle">{kind.blurb}</p>
            {isCompany ? (
              <ul className="mt-2 space-y-1 text-2xs leading-relaxed text-fg-faint">
                <li>Check the careers page and LinkedIn Jobs before writing to anyone.</li>
                <li>Find one engineer or the hiring manager inside, and add them as a person.</li>
                <li>Someone from your own university inside the company is worth ten cold contacts.</li>
                <li>No role open? Ask whether they take graduates, not for a job.</li>
              </ul>
            ) : (
            <ul className="mt-2 space-y-1 text-2xs leading-relaxed text-fg-faint">
              <li>Connect with no note. Message properly once they accept.</li>
              <li>80-150 words. One specific overlap, named. A small ask with an easy no.</li>
              <li>Ask whether the team is worth applying to - not for a referral.</li>
              <li>Two or three follow-ups, 4-7 days apart, then stop.</li>
            </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
