import { LogoLoader } from "@/components/logo";
import { Card, Skeleton } from "@/components/ui";

/**
 * Sources reads spend ledgers off disk as well as the database, so it is the
 * slowest of the three pages and the one that most needed something to look at.
 */
export default function SourcesLoading() {
  return (
    <div className="space-y-5">
      <LogoLoader />
      <div>
        <Skeleton className="h-6 w-28" />
        <Skeleton className="mt-2 h-3 w-[32rem] max-w-full" />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-control border border-line bg-surface px-3.5 py-2.5">
            <Skeleton className="h-2.5 w-20" />
            <Skeleton className="mt-2 h-6 w-12" />
            <Skeleton className="mt-1.5 h-2.5 w-24" />
          </div>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-5 w-20" />
            </div>
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-1.5 w-full rounded-full" />
            <div className="grid grid-cols-2 gap-3 border-t border-line pt-3">
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-8 w-28" />
            </div>
            <Skeleton className="h-7 w-full" />
          </Card>
        ))}
      </div>
    </div>
  );
}
