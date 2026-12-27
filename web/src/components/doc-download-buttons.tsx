import { FileDown, ScanLine } from "lucide-react";
import { latestGenerated, type GeneratedDoc } from "@/lib/job-docs";
import { cn } from "@/lib/utils";

/* Same bands as the dashboard badge. Recruiters filter at 70-75, so the colour
   has to change at 75 rather than at some friendlier number. */
function atsTint(score: number) {
  if (score >= 85) return "bg-emerald-500/15 text-emerald-200 ring-emerald-500/30";
  if (score >= 75) return "bg-green-500/15 text-green-200 ring-green-500/30";
  if (score >= 65) return "bg-amber-500/15 text-amber-200 ring-amber-500/30";
  if (score >= 50) return "bg-orange-500/15 text-orange-200 ring-orange-500/30";
  return "bg-red-500/15 text-red-200 ring-red-500/30";
}

const base =
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium ring-1 ring-inset transition";

/**
 * The CV and the cover letter for this job, downloadable from the header.
 *
 * The files were already on the page - under Files, several scroll-lengths
 * down, mixed in with uploaded job-description PDFs and every superseded build.
 * The two they actually attach to an application belong next to "Open job
 * post", because opening the posting and downloading the CV are the same
 * action performed one after the other.
 *
 * Only the newest of each kind appears, and it is always a file that can be
 * sent as it is - the yellow review copy is no longer built, and any older one
 * stays under Files. `?download` forces a save rather than a preview.
 */
export function DocDownloadButtons({
  docs,
  atsScore,
}: {
  docs: GeneratedDoc[];
  /** ATS simulation of the CV that would actually be sent, when one has run. */
  atsScore?: { score: number; band: string } | null;
}) {
  const { cv, letter } = latestGenerated(docs);
  if (!cv && !letter) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {cv && (
        <a
          href={`/api/attachments/${cv.id}?download`}
          title={`Download ${cv.filename} - the copy to send`}
          className={cn(
            base,
            "bg-indigo-500/15 text-indigo-200 ring-indigo-500/35 hover:bg-indigo-500/30",
          )}
        >
          <FileDown size={14} /> CV
          {atsScore && (
            <span
              title={`ATS ${atsScore.score.toFixed(0)}/100 - ${atsScore.band}. Most recruiters filter at 70-75.`}
              className={cn(
                "-mr-1 ml-0.5 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-2xs font-semibold tabular-nums ring-1 ring-inset",
                atsTint(atsScore.score),
              )}
            >
              <ScanLine size={10} />
              {atsScore.score.toFixed(0)}
            </span>
          )}
        </a>
      )}

      {letter && (
        <a
          href={`/api/attachments/${letter.id}?download`}
          title={`Download ${letter.filename}`}
          className={cn(
            base,
            "bg-emerald-500/15 text-emerald-200 ring-emerald-500/35 hover:bg-emerald-500/30",
          )}
        >
          <FileDown size={14} /> Cover letter
        </a>
      )}
    </div>
  );
}
