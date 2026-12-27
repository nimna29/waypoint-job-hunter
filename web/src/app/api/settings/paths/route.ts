import fs from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { NextResponse } from "next/server";
import { z } from "zod";
import { DATA_ROOT, writeLocalSettings } from "@/lib/paths";
import { pathsReport as report } from "@/lib/paths-report";

export const dynamic = "force-dynamic";

/**
 * GET /api/settings/paths - every folder the app uses and where each came from.
 * PUT /api/settings/paths { backupDir?, cvTemplate? } - change the two a user
 * chooses. `null` or "" goes back to the default.
 *
 * Nothing is saved until it is proved to work: a backup folder must be one the
 * app can create and write a file into, and a template must open as a Word
 * document. A setting that looks fine and fails at the first backup is worse
 * than being told now.
 */

export async function GET() {
  return NextResponse.json(report());
}

const Body = z.object({
  backupDir: z.string().max(1000).nullable().optional(),
  cvTemplate: z.string().max(1000).nullable().optional(),
});

/** The user's input as a full path: quotes from "Copy as path" stripped, relative to the data folder. */
const clean = (s: string) => path.resolve(DATA_ROOT, s.trim().replace(/^["']|["']$/g, ""));

function checkBackupDir(dir: string): string | null {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    return `That folder cannot be created: ${(e as Error).message}`;
  }
  if (!fs.statSync(dir).isDirectory()) return "That is a file, not a folder.";
  const probe = path.join(dir, `.job-hunter-write-test-${process.pid}`);
  try {
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe, { force: true });
  } catch (e) {
    return `The app cannot write into that folder: ${(e as Error).message}`;
  }
  return null;
}

function checkTemplate(file: string): string | null {
  if (!fs.existsSync(file)) return "There is no file at that path.";
  if (path.extname(file).toLowerCase() !== ".docx") return "The template has to be a Word .docx file.";
  try {
    const zip = new AdmZip(file);
    if (!zip.getEntry("word/document.xml")) return "That file does not open as a Word document.";
  } catch {
    return "That file does not open as a Word document.";
  }
  return null;
}

export async function PUT(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const { backupDir, cvTemplate } = parsed.data;

  const patch: { backupDir?: string | null; cvTemplate?: string | null } = {};
  if (backupDir !== undefined) {
    if (backupDir === null || !backupDir.trim()) patch.backupDir = null;
    else {
      const dir = clean(backupDir);
      const why = checkBackupDir(dir);
      if (why) return NextResponse.json({ error: why, field: "backupDir" }, { status: 400 });
      patch.backupDir = dir;
    }
  }
  if (cvTemplate !== undefined) {
    if (cvTemplate === null || !cvTemplate.trim()) patch.cvTemplate = null;
    else {
      const file = clean(cvTemplate);
      const why = checkTemplate(file);
      if (why) return NextResponse.json({ error: why, field: "cvTemplate" }, { status: 400 });
      patch.cvTemplate = file;
    }
  }

  try {
    writeLocalSettings(patch);
  } catch (e) {
    return NextResponse.json({ error: `Could not save the settings file: ${(e as Error).message}` }, { status: 500 });
  }
  return NextResponse.json(report());
}
