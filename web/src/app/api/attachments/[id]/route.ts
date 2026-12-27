import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { prisma } from "@/lib/db";
import { isAllowed, resolveStored, safeName } from "@/lib/uploads";


export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Serves an uploaded file back to the browser (inline preview for images/PDFs). */
export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const att = await prisma.attachment.findUnique({ where: { id } });
  if (!att) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // The database holds the bytes, because only the database is backed up.
  // data/uploads/ is a convenience copy for reading files from the repo, so if
  // it has gone missing the download still works - and the copy is rewritten.
  let buf: Buffer | null = att.data ? Buffer.from(att.data) : null;

  if (!buf) {
    try {
      buf = await fs.readFile(resolveStored(att.path));
    } catch {
      return NextResponse.json(
        { error: "The file is missing from both the database and data/uploads." },
        { status: 410 },
      );
    }
  } else {
    try {
      const abs = resolveStored(att.path);
      await fs.access(abs);
    } catch {
      // Restored database, empty uploads folder: put the file back on disk so
      // Claude Code can read it again without anyone having to think about it.
      try {
        const abs = resolveStored(att.path);
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await fs.writeFile(abs, buf);
      } catch {
        /* read-only or missing volume - serving from the database is enough */
      }
    }
  }

  // `download` forces a save-as instead of an inline preview.
  const download = new URL(_req.url).searchParams.get("download") !== null;

  // Only the types an upload may have are ever shown inline. Anything else -
  // possible only through an imported backup - downloads as plain bytes, and
  // the browser may not guess a type (nosniff) - an HTML or SVG file shown
  // inline would run script in the app's origin. Security review, 2026-11-21.
  const inline = !download && isAllowed(att.mimeType) && !att.mimeType.startsWith("text/html");
  const filename = safeName(att.filename) || "file";
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": inline ? att.mimeType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Length": String(buf.length),
      // no-cache, not max-age: a rebuilt CV keeps its id (registerArtifact
      // updates in place), so a cached copy would hand them the previous build.
      "Cache-Control": "private, no-cache",
    },
  });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const att = await prisma.attachment.findUnique({ where: { id } });
  if (!att) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    await fs.unlink(resolveStored(att.path));
  } catch {
    // already gone from disk - still remove the record
  }

  await prisma.attachment.delete({ where: { id } });
  await prisma.activity.create({
    data: {
      jobId: att.jobId,
      type: "ATTACHMENT_REMOVED",
      message: `Removed ${att.filename}`,
    },
  });

  return NextResponse.json({ ok: true });
}
