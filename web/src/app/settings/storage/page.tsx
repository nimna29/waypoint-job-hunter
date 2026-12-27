import { HardDrive } from "lucide-react";
import { pathsReport } from "@/lib/paths-report";
import { StoragePaths } from "@/components/settings/storage-paths";

export const dynamic = "force-dynamic";
export const metadata = { title: "Storage & folders - Settings - Waypoint" };

/**
 * Where the app keeps things on this computer, and the two a user chooses.
 *
 * Their words, 2026-11-21: "give users choice to give there paths for like DB
 * backup". The values live in job-hunter.config.json in the data folder, per
 * computer (lib/paths.ts).
 */
export default function StorageSettingsPage() {
  const initial = pathsReport();

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <HardDrive size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Storage &amp; folders</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            Where your backups go, which Word file your CVs are built from, and every other folder
            the app uses on this computer.
          </p>
        </div>
      </header>

      <StoragePaths initial={initial} />
    </div>
  );
}
