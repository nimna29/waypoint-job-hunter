import { ArchiveRestore, Database } from "lucide-react";
import { prisma } from "@/lib/db";
import { backupDir } from "@/lib/paths";
import { APP_VERSION, currentCounts } from "@/lib/backup/transfer";
import { BackupTransfer } from "@/components/settings/backup-transfer";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Backup & restore - Settings - Waypoint" };

/**
 * Download the whole database as one file, and import one.
 *
 * Their words, 2026-11-21: "in the setting give a option to download the db
 * backup and import, so I can donwload it and import it into new version of the
 * app." This is how data moves into the packaged desktop app and between
 * versions; the format is in lib/backup/transfer.ts.
 */
export default async function BackupSettingsPage() {
  const counts = await currentCounts(prisma);
  const totalRows = Object.values(counts).reduce((a, b) => a + b, 0);
  const size = await prisma
    .$queryRaw<{ size: string }[]>`select pg_size_pretty(pg_database_size(current_database())) as size`
    .then((r) => r[0]?.size ?? null)
    .catch(() => null);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <ArchiveRestore size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Backup &amp; restore</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            Take all of your data with you as one file, and load it into a new install or a newer
            version of the app.
          </p>
        </div>
      </header>

      <BackupTransfer
        version={APP_VERSION}
        harvestRows={counts.HarvestAdvert ?? 0}
        totalRows={totalRows}
        dbSize={size}
        backupDir={backupDir()}
      />

      <Card className="p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
          <Database size={14} className="text-accent" aria-hidden /> How this differs from Back up DB
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-fg-subtle">
          <span className="text-fg-muted">Back up DB</span> on the dashboard takes a Postgres dump - an
          exact copy for disaster recovery, restored with <code className="text-fg-muted">npm run db:restore</code>.
          A file from this page is the app&apos;s own format instead: it is read through the schema of the
          version importing it, so a field a newer version dropped is ignored and a field it added takes
          its default. Use this page to move between computers and versions; keep using Back up DB for
          the daily copy.
        </p>
      </Card>
    </div>
  );
}
