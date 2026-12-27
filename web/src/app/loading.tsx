import { LogoLoader } from "@/components/logo";
import { Skeleton, StatsSkeleton, FilterBarSkeleton, TableSkeleton } from "@/components/ui";

/**
 * What the dashboard looks like while Postgres is being read.
 *
 * The shapes match the real page - eight tiles, a filter bar, three tables -
 * so the content lands into the space already reserved for it instead of the
 * page assembling itself from a blank screen.
 */
export default function DashboardLoading() {
  return (
    <div className="space-y-6">
      <LogoLoader />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Skeleton className="h-6 w-56" />
          <Skeleton className="mt-2 h-3 w-96 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-40" />
        </div>
      </div>

      <StatsSkeleton />
      <FilterBarSkeleton />

      {["w-24", "w-28", "w-36"].map((w, i) => (
        <section key={i} className="space-y-2.5">
          <div className="flex items-center gap-3">
            <Skeleton className={`h-4 ${w}`} />
            <Skeleton className="h-4 w-6" />
          </div>
          <TableSkeleton rows={i === 0 ? 5 : 3} />
        </section>
      ))}
    </div>
  );
}
