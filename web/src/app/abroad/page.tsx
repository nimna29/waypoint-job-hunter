import { JobDashboard, type SP } from "@/components/job-dashboard";

export const dynamic = "force-dynamic";

export const metadata = { title: "Jobs Abroad - Waypoint" };

/**
 * Jobs Abroad (2026-11-02) - IT roles outside the UK that come with a
 * skilled-migration route, on the same board UI as the dashboard. Its own tab
 * rather than a third position on the IT / Other switch, because it answers a
 * different question: not which job, but which country.
 */
export default async function AbroadPage({ searchParams }: { searchParams: Promise<SP> }) {
  return <JobDashboard sp={await searchParams} track="ABROAD" basePath="/abroad" />;
}
