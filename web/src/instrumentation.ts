/**
 * Runs once when the server process starts (Next.js instrumentation hook).
 *
 * Starts the in-app schedule for the daily harvest (lib/harvest-schedule.ts),
 * which does nothing unless a time is set in Settings > Sources, and the hourly
 * clearing of day-old Brave results (lib/brave.ts). Node only:
 * the harvest starts child processes, which the edge runtime cannot.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startHarvestScheduler } = await import("./lib/harvest-schedule");
    startHarvestScheduler();
    const { deleteOldBraveResults } = await import("./lib/brave");
    deleteOldBraveResults();
    setInterval(deleteOldBraveResults, 3600_000).unref?.();
  }
}
