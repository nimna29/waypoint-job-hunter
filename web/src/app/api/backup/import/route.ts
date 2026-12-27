import crypto from "crypto";
import fs from "fs";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { guardRequest } from "@/lib/request-guard";
import { currentCounts, inspectBackup, uploadPath } from "@/lib/backup/transfer";

export const dynamic = "force-dynamic";

/** Larger than any real backup, small enough that a wrong file cannot fill the disk. */
const MAX_BYTES = 8 * 1024 ** 3;

/**
 * POST /api/backup/import - step one of an import: upload the file and check it.
 *
 * The body is the raw file. It is written to the temp folder, read through end
 * to end (format, row counts, end marker, schema differences) and NOTHING in
 * the database changes. The reply is a preview - what the backup holds against
 * what is here now - and a token for step two, `/api/backup/import/apply`.
 */
export async function POST(req: Request) {
  // Outside the middleware (it would cut a large backup off at 10 MB), so the
  // same guard runs here.
  const refused = guardRequest(req);
  if (refused) return refused;
  if (!req.body) return NextResponse.json({ error: "No file was sent." }, { status: 400 });

  const token = crypto.randomBytes(12).toString("hex");
  const file = uploadPath(token);
  let bytes = 0;
  try {
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        bytes += chunk.length;
        cb(bytes > MAX_BYTES ? new Error("The file is too large to be a backup.") : null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(req.body as import("stream/web").ReadableStream),
      counter,
      fs.createWriteStream(file),
    );

    const inspection = await inspectBackup(file);
    const now = await currentCounts(prisma);
    return NextResponse.json({ token, bytes, inspection, current: now });
  } catch (e) {
    await fs.promises.rm(file, { force: true });
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "The file could not be read." },
      { status: 400 },
    );
  }
}

/** DELETE /api/backup/import?token=... - throw away an upload that was not imported. */
export async function DELETE(req: Request) {
  const refused = guardRequest(req);
  if (refused) return refused;
  const token = new URL(req.url).searchParams.get("token") ?? "";
  try {
    await fs.promises.rm(uploadPath(token), { force: true });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Bad token" }, { status: 400 });
  }
}
