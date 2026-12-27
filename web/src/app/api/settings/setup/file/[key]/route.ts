import { NextResponse } from "next/server";
import { z } from "zod";
import { readSetupFile, writeSetupFile } from "@/lib/setup";
import { SETUP_FILES, type SetupFileKey } from "@/lib/setup-shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/settings/setup/file/<evidence|rules|other|voice> - one profile file as it
 *   is now (disk, else the vault copy), with the example it starts from.
 * PUT { text } - save it to profile/ in the data folder.
 *
 * Only the files in SETUP_FILES, by key - the client never names a path.
 */

type Ctx = { params: Promise<{ key: string }> };

const MAX_CHARS = 400_000;

function keyOf(raw: string): SetupFileKey | null {
  return raw in SETUP_FILES ? (raw as SetupFileKey) : null;
}

export async function GET(_req: Request, { params }: Ctx) {
  const key = keyOf((await params).key);
  if (!key) return NextResponse.json({ error: "Unknown file" }, { status: 404 });
  return NextResponse.json({ ...(await readSetupFile(key)), starter: SETUP_FILES[key].starter });
}

const Body = z.object({ text: z.string().max(MAX_CHARS, "That is too long to save here.") });

export async function PUT(req: Request, { params }: Ctx) {
  const key = keyOf((await params).key);
  if (!key) return NextResponse.json({ error: "Unknown file" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Bad request" }, { status: 400 });
  }
  if (!parsed.data.text.trim()) return NextResponse.json({ error: "There is nothing to save." }, { status: 400 });
  try {
    return NextResponse.json(await writeSetupFile(key, parsed.data.text));
  } catch (e) {
    return NextResponse.json({ error: `Could not save the file: ${(e as Error).message}` }, { status: 500 });
  }
}
