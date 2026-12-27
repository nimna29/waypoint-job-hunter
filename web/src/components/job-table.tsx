import { ProgressLink } from "./navigation-progress";
import { ExternalLink, Pin, ShieldAlert, AlertTriangle, Car, FileDown, ScanLine, ClipboardList } from "lucide-react";
import type { Job } from "@prisma/client";
import { FitScore, StatusChip, WorkModeChip, EmptyState, Chip, LinkCheckChip } from "./ui";
import { DeleteJobButton } from "./delete-job";
import { CopyJobButton } from "./copy-job-button";
import { JobRow } from "./job-row";
import { SelectAllJobs, SelectJob } from "./job-selection";
import {
  EMPLOYMENT_META, LEVEL_META, DRIVING_META,
  assignmentOutstanding, assignmentOverdue, assignmentDaysLeft,
} from "@/lib/constants";
import { formatDay, formatSalary, relativeDays, cn } from "@/lib/utils";
import type { PriorityNote } from "@/lib/priority";

const th =
  "px-3 py-2 text-left text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle";
const td = "px-3 py-2.5 align-middle";
/* The Actions column under 1280px: pinned to the right edge of the scrolling
   table, opaque so the columns scroll beneath it, with a shadow to show it. */
const PINNED = "sticky right-0 z-[1] shadow-[-10px_0_10px_-10px_rgba(0,0,0,0.7)] xl:static xl:shadow-none";
/* Opaque cells do not show the row's hover tint, so the same tint is painted
   over the surface colour as an image. */
const PINNED_ROW =
  "bg-surface group-hover:bg-[linear-gradient(rgb(255_255_255/0.035),rgb(255_255_255/0.035))] xl:bg-transparent xl:group-hover:bg-none";

/** A generated .docx sitting against a job, ready to download. */
export type JobDoc = {
  id: string;
  filename: string;
  kind: string;
  /** ATS simulation of this file against this job, when one has been run. */
  ats?: { score: number; band: string } | null;
};

/* Same bands as the job page. Recruiters filter at 70-75, so the colour has to
   change at 75 rather than at some friendlier number. */
function atsTint(score: number) {
  if (score >= 85) return "bg-emerald-500/15 text-emerald-200 ring-emerald-500/30";
  if (score >= 75) return "bg-green-500/15 text-green-200 ring-green-500/30";
  if (score >= 65) return "bg-amber-500/15 text-amber-200 ring-amber-500/30";
  if (score >= 50) return "bg-orange-500/15 text-orange-200 ring-orange-500/30";
  return "bg-red-500/15 text-red-200 ring-red-500/30";
}

/**
 * The Word files for one job, straight from the board.
 *
 * The point is that the user never has to open the job, let alone go digging in
 * applications/<slug>/, to get the file they are about to attach to an
 * application form. `?download` forces a save rather than a preview.
 *
 * Only the newest CV and the newest letter reach here - see the filtering in
 * src/app/page.tsx, which also drops any legacy highlighted review copy. Every
 * file on this row is therefore one they can send as it is.
 */
function DocDownloads({ docs }: { docs: JobDoc[] }) {
  if (!docs.length) return null;
  const rank = (d: JobDoc) => (d.kind === "TAILORED_CV" ? 0 : 1);
  const ordered = [...docs].sort((a, b) => rank(a) - rank(b));
  const ats = docs.find((d) => d.kind === "TAILORED_CV")?.ats;
  return (
    <>
      {ordered.map((d) => {
        const isCv = d.kind === "TAILORED_CV";
        return (
          <a
            key={d.id}
            href={`/api/attachments/${d.id}?download`}
            title={`Download ${d.filename}`}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-chip px-2 text-2xs font-medium ring-1 ring-inset transition",
              isCv
                ? "bg-indigo-500/15 text-indigo-200 ring-indigo-500/35 hover:bg-indigo-500/30"
                : "bg-emerald-500/15 text-emerald-200 ring-emerald-500/35 hover:bg-emerald-500/30",
            )}
          >
            <FileDown size={11} aria-hidden />
            {isCv ? "CV" : "Letter"}
          </a>
        );
      })}
      {/* The ATS score of the CV that would actually be sent. A tailored CV
          that cannot clear a keyword filter is worth knowing about from the
          board, not only after opening the job. */}
      {ats && (
        <span
          title={`ATS ${ats.score.toFixed(0)}/100 - ${ats.band}. Most recruiters filter at 70-75.`}
          className={cn(
            "inline-flex h-7 items-center gap-1 rounded-chip px-1.5 text-2xs font-semibold tabular-nums ring-1 ring-inset",
            atsTint(ats.score),
          )}
        >
          <ScanLine size={11} aria-hidden />
          {ats.score.toFixed(0)}
        </span>
      )}
    </>
  );
}

export function JobTable({
  jobs,
  docsByJob = {},
  caption,
  priority,
}: {
  jobs: Job[];
  docsByJob?: Record<string, JobDoc[]>;
  /** In the Apply next view: each row's rank and the reason it is there. */
  priority?: Record<string, PriorityNote>;
  /** Named for screen readers, which announce a table by its caption. */
  caption?: string;
}) {
  if (jobs.length === 0) {
    return (
      <EmptyState
        message="No jobs match the current filters."
        hint="Widen the freshness window, or ask Claude Code to run a new search."
      />
    );
  }

  return (
    /*
      Narrower screens - 2026-11-09, their words: "needs to be responsive to
      desktop screen sizes and tab sizes". The table needed 1040px, so on a
      1024px laptop or a tablet the Apply button sat off the right edge of a
      scrolling card. Under 1280px Mode moves into the Location cell, Posted
      under the salary, Type goes (nearly always "Full-time"), and the Actions
      column is pinned to the right edge so Apply is never scrolled away.
    */
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table className="w-full min-w-[860px] border-collapse text-sm xl:min-w-[1040px]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="border-b border-line bg-surface-2/70">
          <tr>
            <th scope="col" className="h-px w-10 p-0">
              <SelectAllJobs ids={jobs.map((j) => j.id)} label={caption ?? "this table"} />
            </th>
            <th scope="col" className={cn(th, "w-[68px] pl-1")}>Fit</th>
            <th scope="col" className={th}>Role</th>
            <th scope="col" className={cn(th, "w-[132px] xl:w-[164px]")}>Company</th>
            <th scope="col" className={cn(th, "w-[132px] xl:w-[150px]")}>Location</th>
            <th scope="col" className={cn(th, "hidden w-[90px] xl:table-cell")}>Mode</th>
            <th scope="col" className={cn(th, "hidden w-[110px] xl:table-cell")}>Type</th>
            <th scope="col" className={cn(th, "w-[108px] text-right")}>Salary</th>
            <th scope="col" className={cn(th, "hidden w-[84px] text-right xl:table-cell")}>Posted</th>
            <th scope="col" className={cn(th, "w-[112px]")}>Status</th>
            {/* Wide enough for a row with no files. A CV and a letter widen it by
                themselves; reserving their space cut every job title short. */}
            <th scope="col" className={cn(th, PINNED, "w-[150px] bg-surface-2 text-right")}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
            const level = job.experienceLevel !== "UNKNOWN" ? LEVEL_META[job.experienceLevel] : null;
            /* The raw seniority string from the advert, unless it just repeats
               the level chip next to it - "Junior  Junior" said nothing twice. */
            const seniority =
              job.seniority && job.seniority.toLowerCase() !== level?.label.toLowerCase() &&
              job.seniority.toLowerCase() !== level?.short.toLowerCase()
                ? job.seniority
                : null;

            return (
              <JobRow
                key={job.id}
                jobId={job.id}
                className="group border-b border-line/60 transition last:border-0 hover:bg-white/[0.035]"
              >
                {/* h-px gives the cell a height its label can fill. */}
                <td className="h-px p-0">
                  <SelectJob id={job.id} title={job.title} />
                </td>

                <td className={cn(td, "pl-1")}>
                  <FitScore score={job.fitScore} provisional={job.provisional} />
                </td>

                <td className={td}>
                  <ProgressLink
                    href={`/jobs/${job.id}`}
                    className="flex items-start gap-1.5 font-medium text-fg transition group-hover:text-accent-soft"
                  >
                    {job.pinned && (
                      <Pin size={12} className="mt-1 shrink-0 text-amber-400" aria-label="Pinned" />
                    )}
                    {priority?.[job.id] && (
                      <span
                        className="mt-px inline-grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-violet-500/20 px-1 text-2xs font-semibold tabular-nums text-violet-200 ring-1 ring-inset ring-violet-500/40"
                        aria-label={`Priority ${priority[job.id].rank}`}
                      >
                        {priority[job.id].rank}
                      </span>
                    )}
                    <span className="line-clamp-2 leading-snug">{job.title}</span>
                  </ProgressLink>
                  {/* Why it is on the list, and the closing date - the two things
                      that decided its place, which the fit score does not show. */}
                  {priority?.[job.id] && (
                    <p className="mt-1 max-w-[560px] text-xs leading-snug text-violet-200/80">
                      {job.closingAt && (
                        <strong className="font-semibold text-red-300">
                          Closes {formatDay(job.closingAt, { weekday: "short", day: "numeric", month: "short" })}.{" "}
                        </strong>
                      )}
                      {priority[job.id].why}
                    </p>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {level && <Chip className={level.chip}>{level.short}</Chip>}
                    {seniority && <span className="text-2xs text-fg-faint">{seniority}</span>}
                    {job.requiresSecurityClearance && (
                      <span
                        title="Requires security clearance - not eligible"
                        className="inline-flex items-center gap-0.5 text-2xs text-red-400"
                      >
                        <ShieldAlert size={11} aria-hidden /> clearance
                      </span>
                    )}
                    {job.visaSponsorship === "NOT_AVAILABLE" && (
                      <span
                        title="Employer states no sponsorship available"
                        className="inline-flex items-center gap-0.5 text-2xs text-orange-400"
                      >
                        <AlertTriangle size={11} aria-hidden /> no sponsorship
                      </span>
                    )}
                    {job.visaSponsorship === "AVAILABLE" && (
                      <span className="text-2xs text-emerald-400">sponsors</span>
                    )}
                    {/* Jobs Abroad: the permit route the job would be done on. */}
                    {job.visaRoute && (
                      <span title={`Visa route: ${job.visaRoute}`} className="text-2xs text-emerald-300/90">
                        {job.visaRoute}
                      </span>
                    )}
                    {DRIVING_META[job.drivingLicence] && (
                      <span
                        title={DRIVING_META[job.drivingLicence]!.label}
                        className={cn(
                          "inline-flex items-center gap-0.5 text-2xs",
                          job.drivingLicence === "REQUIRED" ? "text-red-400" : "text-amber-400",
                        )}
                      >
                        <Car size={11} aria-hidden />
                        {job.drivingLicence === "REQUIRED" ? "licence required" : "licence desirable"}
                      </span>
                    )}
                    {/* A task owed back to this employer. Red once the date has
                        passed, amber before it, and absent the rest of the time -
                        the same discipline as the "needs a PDF" badge. */}
                    {assignmentOutstanding(job) && (
                      <span
                        title={
                          job.assignmentNote?.trim()
                            ? `Assignment to do: ${job.assignmentNote}`
                            : "An assignment is still to be handed in"
                        }
                        className={cn(
                          "inline-flex items-center gap-0.5 text-2xs",
                          assignmentOverdue(job) ? "text-red-400" : "text-amber-400",
                        )}
                      >
                        <ClipboardList size={11} aria-hidden />
                        {(() => {
                          const d = assignmentDaysLeft(job);
                          if (d === null) return "assignment";
                          if (d < 0) return `assignment ${Math.abs(d)}d overdue`;
                          if (d === 0) return "assignment due today";
                          return `assignment in ${d}d`;
                        })()}
                      </span>
                    )}
                    <LinkCheckChip
                      check={job.linkCheck}
                      note={job.linkCheckNote}
                      description={job.description}
                    />
                  </div>
                </td>

                <td className={cn(td, "text-fg-muted")}>
                  <span className="line-clamp-2">
                    {job.company || <em className="text-fg-faint">unknown</em>}
                  </span>
                </td>

                <td className={cn(td, "text-fg-subtle")}>
                  <span className="line-clamp-2">
                    {job.location || <em className="text-fg-faint">unknown</em>}
                  </span>
                  {/* The Mode column's chip, while that column is hidden. */}
                  <span className="mt-1 block xl:hidden">
                    <WorkModeChip mode={job.workMode} />
                  </span>
                </td>

                <td className={cn(td, "hidden xl:table-cell")}>
                  <WorkModeChip mode={job.workMode} />
                </td>

                <td className={cn(td, "hidden text-xs text-fg-subtle xl:table-cell")}>
                  {EMPLOYMENT_META[job.employmentType]}
                </td>

                <td className={cn(td, "text-right text-xs tabular-nums text-fg-muted")}>
                  {formatSalary(job)}
                  {/* The Posted column, while it is hidden. */}
                  <span className="mt-1 block text-2xs text-fg-faint xl:hidden">{relativeDays(job.postedAt)}</span>
                </td>

                <td
                  className={cn(td, "hidden text-right text-xs tabular-nums text-fg-subtle xl:table-cell")}
                  title={job.postedAt ? job.postedAt.toISOString().slice(0, 10) : "unknown"}
                >
                  {relativeDays(job.postedAt)}
                </td>

                <td className={td}>
                  <StatusChip status={job.status} />
                </td>

                <td className={cn(td, PINNED, PINNED_ROW)}>
                  {/* The row itself opens the job, so these have to read as
                      separate, deliberate actions rather than decoration. The
                      files sit left of the divider, what you do with the row
                      sits right of it. */}
                  <div className="flex items-center justify-end gap-1.5">
                    <DocDownloads docs={docsByJob[job.id] ?? []} />
                    {/* Copies "title\ncompany", which is what they paste into chat
                        when they want a CV and a letter written for a job. */}
                    <CopyJobButton title={job.title} company={job.company} />
                    {job.applyUrl ? (
                      <a
                        href={job.applyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open the posting: ${job.applyUrl}`}
                        className="inline-flex h-7 items-center gap-1 rounded-chip bg-accent/15 px-2 text-2xs font-medium text-accent-soft ring-1 ring-inset ring-accent/35 transition hover:bg-accent/30 hover:text-white"
                      >
                        Apply
                        <ExternalLink size={11} aria-hidden />
                      </a>
                    ) : (
                      <span
                        title="No link saved for this job"
                        className="inline-flex h-7 items-center rounded-chip px-2 text-2xs text-fg-faint ring-1 ring-inset ring-line"
                      >
                        no link
                      </span>
                    )}
                    <DeleteJobButton jobId={job.id} title={job.title} company={job.company} />
                  </div>
                </td>
              </JobRow>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
