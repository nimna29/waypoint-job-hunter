import { NextResponse } from "next/server";
import { plain, runScript } from "@/lib/tasks";

export const dynamic = "force-dynamic";

/**
 * POST /api/backup/sync - put every file on disk into the database, so the
 * download that follows really holds everything. Added 2026-11-22.
 *
 * The portable download (GET /api/backup/export) reads the database only. A
 * CV, letter or profile file changed on disk since the last Back up DB, and a
 * job upload not yet copied in, would be missing from it - and a backup is the
 * one thing that must not be quietly incomplete, least of all the one a user
 * moves to a new install with. Settings > Backup & restore calls this first;
 * it runs the same two pushes as Back up DB, without the dump.
 *
 * A vault conflict (the file changed on disk AND in the database) is left
 * alone, as always, and reported, so the user can decide before downloading.
 */
export async function POST() {
  const uploads = await runScript("attachments-sync", ["--push"]);
  const vault = await runScript("vault", ["push"]);
  const vaultOut = plain(vault.output);

  // "2 conflict(s) left alone - ..." followed by one indented path per line.
  const conflicts: string[] = [];
  const lines = vaultOut.split("\n");
  const at = lines.findIndex((l) => /conflict\(s\) left alone/.test(l));
  if (at >= 0) {
    for (const l of lines.slice(at + 1)) {
      const m = /^ {2}(\S.*)$/.exec(l);
      if (!m) break;
      conflicts.push(m[1].trim());
    }
  }
  const last = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean).slice(-1)[0] ?? "";

  return NextResponse.json({
    ok: uploads.ok && (vault.ok || conflicts.length > 0),
    conflicts,
    uploads: { ok: uploads.ok, summary: last(plain(uploads.output)) },
    vault: { ok: vault.ok, summary: lines.map((l) => l.trim()).filter((l) => /^Stored /.test(l))[0] ?? last(vaultOut) },
  });
}
