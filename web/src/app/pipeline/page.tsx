import { prisma } from "@/lib/db";
import { needsPdf } from "@/lib/constants";
import { PipelineBoard, type PipelineJob } from "@/components/pipeline-board";
import { EmptyState } from "@/components/ui";
import { TrackSwitch } from "@/components/track-switch";
import { currentTrack } from "@/lib/track-server";
import type { JobTrack } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * Kanban view of the whole application pipeline.
 *
 * The page does the reading and the "needs a PDF" ruling; everything
 * interactive - dragging between columns, filtering, collapsing - lives in
 * PipelineBoard so the browser never has to touch Prisma.
 */
export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  /* The same side as the dashboard - one switch, one pipeline per side. Jobs
     Abroad is not on the switch, so its tab links here with ?track=abroad. */
  const sp = await searchParams;
  const abroad = String(sp.track ?? "").toLowerCase() === "abroad";
  const track: JobTrack = abroad ? "ABROAD" : await currentTrack();
  const rows = await prisma.job.findMany({
    where: { track },
    select: {
      id: true, title: true, company: true, location: true, applyUrl: true,
      status: true, fitScore: true, provisional: true, pinned: true,
      experienceLevel: true, linkCheck: true, description: true,
      salaryMin: true, salaryMax: true, salaryCurrency: true,
      salaryPeriod: true, salaryRaw: true, postedAt: true, closingAt: true,
    },
    orderBy: [{ fitScore: { sort: "desc", nulls: "last" } }],
  });

  const jobs: PipelineJob[] = rows.map((j) => ({
    id: j.id,
    title: j.title,
    company: j.company,
    location: j.location,
    applyUrl: j.applyUrl,
    status: j.status,
    fitScore: j.fitScore,
    provisional: j.provisional,
    pinned: j.pinned,
    experienceLevel: j.experienceLevel,
    needsPdf: needsPdf(j),
    salaryMin: j.salaryMin,
    salaryMax: j.salaryMax,
    salaryCurrency: j.salaryCurrency,
    salaryPeriod: j.salaryPeriod,
    salaryRaw: j.salaryRaw,
    postedAt: j.postedAt?.toISOString() ?? null,
    closingAt: j.closingAt?.toISOString() ?? null,
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-fg">
            {track === "OTHER" ? "Pipeline - Other jobs" : track === "ABROAD" ? "Pipeline - Jobs Abroad" : "Pipeline"}
          </h1>
          <p className="mt-0.5 text-xs text-fg-subtle">
            Every tracked application by status. Drag a card between columns to move it.
          </p>
        </div>
        {track !== "ABROAD" && <TrackSwitch track={track} />}
      </div>

      {jobs.length === 0 ? (
        <EmptyState
          message={
            track === "OTHER"
              ? "No Other jobs in the pipeline yet."
              : track === "ABROAD"
                ? "No Jobs Abroad in the pipeline yet."
                : "Nothing in the pipeline yet."
          }
          hint="Ask Claude Code to run a job search, or add a job by hand from the dashboard."
        />
      ) : (
        <PipelineBoard jobs={jobs} />
      )}
    </div>
  );
}
