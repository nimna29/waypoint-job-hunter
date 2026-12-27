import { redirect } from "next/navigation";
import { needsWelcome } from "@/lib/setup";
import { JobDashboard, type SP } from "@/components/job-dashboard";
import { SetupBanner } from "@/components/setup-banner";
import { currentTrack } from "@/lib/track-server";

export const dynamic = "force-dynamic";

/**
 * The dashboard: the job board on whichever side the IT / Other switch is on,
 * under the pointer to Settings > Setup while setup is unfinished.
 */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, track] = await Promise.all([searchParams, currentTrack()]);
  // A database nobody has used opens on the first-run screen.
  if (await needsWelcome()) redirect("/welcome");
  return (
    <>
      <SetupBanner />
      <JobDashboard sp={sp} track={track} />
    </>
  );
}
