import { LogoLoader } from "@/components/logo";
import { Skeleton } from "@/components/ui";

/** Six columns of cards, the shape the board settles into. */
export default function PipelineLoading() {
  return (
    <div className="space-y-4">
      <LogoLoader />
      <div>
        <Skeleton className="h-6 w-28" />
        <Skeleton className="mt-2 h-3 w-96 max-w-full" />
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-panel border border-line bg-surface px-3 py-2.5">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-8 w-28" />
        <Skeleton className="h-8 w-32" />
        <Skeleton className="ml-auto h-8 w-24" />
      </div>

      <div className="flex gap-3 overflow-hidden">
        {[4, 2, 3, 1, 2, 1].map((cards, col) => (
          <div key={col} className="flex w-[296px] shrink-0 flex-col rounded-panel border border-line">
            <div className="flex items-center gap-2 border-b border-line bg-surface px-2.5 py-2.5">
              <Skeleton className="h-2 w-2 rounded-full" />
              <Skeleton className="h-3 w-20" />
              <Skeleton className="ml-auto h-3 w-6" />
            </div>
            <div className="space-y-2 p-2">
              {Array.from({ length: cards }).map((_, i) => (
                <div key={i} className="space-y-2 rounded-control border border-line bg-surface p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <Skeleton className="h-3.5 w-3/5" />
                    <Skeleton className="h-5 w-11 shrink-0" />
                  </div>
                  <Skeleton className="h-3 w-2/5" />
                  <Skeleton className="h-2.5 w-3/4" />
                  <div className="flex gap-1">
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-12" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
