import fs from "fs";
import path from "path";
import { prisma } from "@/lib/db";
import { backupDir } from "@/lib/paths";
import { plain, runScript } from "@/lib/tasks";
import {
  EXTENSION, backupToFile, claimRestore, currentCounts, inspectBackup, releaseRestore,
  restoreBackup, stamp, uploadPath,
} from "@/lib/backup/transfer";

export const dynamic = "force-dynamic";

/**
 * POST /api/backup/import/apply { token, confirm: "REPLACE" } - step two: load
 * the checked upload, replacing what is here.
 *
 * Before anything is touched it writes a SAFETY COPY of the current database
 * into the backup folder - the rule is that nothing destructive happens without
 * a backup first, and an import is as destructive as it gets. The only time
 * that is skipped is an empty database (a fresh install), which has nothing to
 * lose.
 *
 * The reply streams NDJSON progress lines, the same way the chat streams:
 *   {"phase":"safety"} {"phase":"safety-done","file":..}
 *   {"phase":"table","table":"Job","done":500,"total":612}
 *   {"phase":"done","counts":{..}}   or   {"phase":"error","error":".."}
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { token?: string; confirm?: string };
  if (body.confirm !== "REPLACE") {
    return Response.json({ error: "The import was not confirmed." }, { status: 400 });
  }
  let file: string;
  try {
    file = uploadPath(body.token ?? "");
    await fs.promises.access(file);
  } catch {
    return Response.json({ error: "That upload has expired - choose the file again." }, { status: 404 });
  }
  if (!claimRestore()) {
    return Response.json({ error: "An import is already running." }, { status: 409 });
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: object) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
        } catch {
          /* the browser went away - the import carries on regardless */
        }
      };
      try {
        const inspection = await inspectBackup(file);

        const now = await currentCounts(prisma);
        const hasData = Object.values(now).some((n) => n > 0);
        if (hasData) {
          send({ phase: "safety" });
          const safety = path.join(backupDir(), `job-hunter-before-import-${stamp()}${EXTENSION}`);
          await backupToFile(prisma, safety, { includeOptional: true });
          send({ phase: "safety-done", file: safety });
        }

        let last = 0;
        const counts = await restoreBackup(prisma, file, inspection, (p) => {
          // One line per batch is plenty; do not flood the browser.
          const t = Date.now();
          if (p.done === 0 || p.done === p.total || t - last > 250) {
            last = t;
            send({ phase: "table", ...p });
          }
        });
        await fs.promises.rm(file, { force: true });

        // The personal files (CVs, letters, profile, recipes) and the uploaded
        // PDFs now exist in the database only. Write them back out to the data
        // folder, as `vault pull` and `files:sync --pull` would after a restore,
        // so the scripts that read them from disk find them - essential when the
        // import is moving someone into the desktop app. Neither overwrites a
        // file changed on disk since it was last synced (vault refuses a
        // conflict), and a failure here leaves the import itself complete.
        send({ phase: "files" });
        const vault = await runScript("vault", ["pull"], 300_000);
        const uploads = await runScript("attachments-sync", ["--pull"], 300_000);
        const files = {
          ok: vault.ok && uploads.ok,
          vault: plain(vault.output).split("\n").filter(Boolean).slice(-2).join(" "),
          uploads: plain(uploads.output).split("\n").filter(Boolean).slice(-1).join(" "),
        };
        if (!files.ok) console.error("after import - writing files back failed:", vault.output, uploads.output);
        send({ phase: "done", counts, files });
      } catch (e) {
        console.error("backup import failed:", e);
        send({ phase: "error", error: e instanceof Error ? e.message : String(e) });
      } finally {
        releaseRestore();
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" },
  });
}
