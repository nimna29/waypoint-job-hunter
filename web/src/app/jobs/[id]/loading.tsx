import { LogoLoader } from "@/components/logo";
import { Card, Skeleton } from "@/components/ui";

/** The job page's own shape: header card, wide description, sidebar panels. */
export default function JobLoading() {
  return (
    <div className="space-y-5">
      <LogoLoader />
      <Skeleton className="h-4 w-36" />

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-3">
            <Skeleton className="h-7 w-2/3 max-w-lg" />
            <div className="flex flex-wrap gap-4">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3.5 w-36" />
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 w-28" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-5 w-20" />
            </div>
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-9 w-9" />
            <Skeleton className="h-9 w-20" />
            <Skeleton className="h-9 w-24" />
            <Skeleton className="h-9 w-36" />
          </div>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-7 w-16" />
            </div>
            <div className="space-y-2.5 p-5">
              {["w-full", "w-11/12", "w-full", "w-10/12", "w-full", "w-9/12", "w-full", "w-8/12"].map(
                (w, i) => (
                  <Skeleton key={i} className={`h-3.5 ${w}`} />
                ),
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          {[3, 6, 5].map((lines, i) => (
            <Card key={i} className="overflow-hidden">
              <div className="border-b border-line px-4 py-3">
                <Skeleton className="h-3 w-28" />
              </div>
              <div className="space-y-2.5 p-4">
                {Array.from({ length: lines }).map((_, n) => (
                  <Skeleton key={n} className={`h-3 ${n % 2 ? "w-3/4" : "w-full"}`} />
                ))}
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
