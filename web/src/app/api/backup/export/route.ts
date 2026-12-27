import { Readable } from "stream";
import { prisma } from "@/lib/db";
import { EXTENSION, gzipSink, snapshotBackup, stamp } from "@/lib/backup/transfer";

export const dynamic = "force-dynamic";

/**
 * GET /api/backup/export?harvest=1 - download the whole database as one
 * portable `.jhbackup` file (see lib/backup/transfer.ts).
 *
 * Streamed: rows are read in pages and gzipped on the way out, so a 300 MB
 * database never sits in memory. The read runs in one REPEATABLE READ
 * snapshot, so the file is consistent even if the app writes meanwhile.
 * Closing the browser tab cancels the read.
 */
export async function GET(req: Request) {
  const includeOptional = new URL(req.url).searchParams.get("harvest") === "1";
  const { gz, write, end } = gzipSink();

  void snapshotBackup(prisma, write, { includeOptional })
    .then(() => end())
    .catch((e) => {
      console.error("backup export failed:", e);
      gz.destroy(e instanceof Error ? e : new Error(String(e)));
    });

  const name = `job-hunter-${stamp()}${includeOptional ? "" : "-no-harvest"}${EXTENSION}`;
  return new Response(Readable.toWeb(gz) as unknown as ReadableStream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
