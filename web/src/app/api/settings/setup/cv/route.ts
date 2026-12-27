import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { extractAnyDocument } from "@/lib/ats/docx-text";
import { DEFAULT_CV_TEMPLATE, cvTemplateInfo, writeLocalSettings } from "@/lib/paths";
import { findProfileHeading } from "@/lib/cv/profile-heading";

export const dynamic = "force-dynamic";

/**
 * POST /api/settings/setup/cv (multipart, field "file") - the Setup step "Your CV".
 *
 * A Word .docx becomes the CV template: tailored CVs are edited inside it and
 * letters borrow its fonts, so it has to be the real file, not a copy of its
 * text. It is saved to profile/cv-template.docx in the data folder - an upload
 * works the same in the desktop app, in Docker and from source, where a typed
 * path would only work for files on the server's own disk. A template already
 * there is kept beside it under a dated name, never overwritten.
 *
 * A PDF cannot be a template (there is nothing to edit inside it), so a PDF is
 * read for its text only.
 *
 * Either way the text comes back, for the next step to start the CV evidence
 * bank from. Nothing is written into the evidence bank here - the user sees it
 * and saves it.
 *
 * Under the middleware's 10 MB body limit (middleware.ts), so the guard runs
 * as usual; a CV is far smaller.
 */

const MAX_BYTES = 8 * 1024 * 1024;

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file was sent." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "That file is over 8 MB - is it the right one?" }, { status: 400 });

  const ext = path.extname(file.name).toLowerCase();
  if (ext !== ".docx" && ext !== ".pdf") {
    return NextResponse.json({ error: "Upload your CV as a Word .docx (best) or a PDF." }, { status: 400 });
  }
  const buf = Buffer.from(await file.arrayBuffer());

  let text = "";
  let note: string | undefined;
  try {
    const doc = await extractAnyDocument(file.name, buf);
    // Contact details often sit in the page header, which the body text leaves out.
    text = [doc.headerFooterText, doc.text].filter((t) => t?.trim()).join("\n\n").trim();
    if (doc.error) note = `Its text could not be read: ${doc.error}`;
  } catch {
    return NextResponse.json({ error: "That file does not open as a Word document." }, { status: 400 });
  }

  let template: string | null = null;
  let kept: string | null = null;
  if (ext === ".docx") {
    try {
      fs.mkdirSync(path.dirname(DEFAULT_CV_TEMPLATE), { recursive: true });
      if (fs.existsSync(DEFAULT_CV_TEMPLATE)) {
        kept = `cv-template-replaced-${stamp()}.docx`;
        fs.copyFileSync(DEFAULT_CV_TEMPLATE, path.join(path.dirname(DEFAULT_CV_TEMPLATE), kept));
      }
      fs.writeFileSync(DEFAULT_CV_TEMPLATE, buf);
      // A template chosen elsewhere (Settings, or CV_TEMPLATE in .env) would
      // still win over the default path - point the setting at the upload.
      if (cvTemplateInfo().from !== "default") writeLocalSettings({ cvTemplate: DEFAULT_CV_TEMPLATE });
      template = DEFAULT_CV_TEMPLATE;
    } catch (e) {
      return NextResponse.json({ error: `Could not save the template: ${(e as Error).message}` }, { status: 500 });
    }
  }

  /* A tailored CV rewrites the paragraph under the profile heading, so a
     template without one can be stored but never tailored - say so now,
     not at the first build. */
  let tailor: string | undefined;
  if (template && text) {
    const found = findProfileHeading(text);
    if (!found) {
      tailor =
        "It has no profile heading the app recognises (Profile, Personal statement, Summary, About me...), so a tailored CV has nowhere to put its paragraph. Add a heading like that above your opening paragraph in Word and upload it again.";
    } else if (!found.hasParagraph) {
      tailor = `It has a "${found.heading}" heading, but no paragraph under it for a tailored CV to rewrite.`;
    }
  }

  return NextResponse.json({ template, kept, text, note, tailor, name: file.name });
}
