import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { extractAnyDocument } from "@/lib/ats/docx-text";
import { cvTemplateInfo } from "@/lib/paths";
import { SETUP_FILES } from "@/lib/setup-shared";
import { prisma } from "@/lib/db";
import { englishFor, getHome } from "@/lib/home";
import { CompleteError, completeOnce, defaultConnection } from "@/lib/llm/complete";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/settings/setup/draft { cvText? } - the Setup step "CV evidence
 * bank": a first draft of profile/master-cv.md written by the user's own AI
 * model from their CV (2026-11-22, the onboarding follow-up "drafting the
 * evidence bank from the uploaded CV").
 *
 * The draft is returned, never saved: the user reads it in the editor, fixes
 * it and presses Save. The model is told to use only what the CV says and to
 * keep a [square-bracket] prompt wherever the CV is silent, so a gap stays a
 * visible gap rather than becoming an invented claim - the evidence bank is
 * the one file every CV and letter is allowed to quote from.
 *
 * The CV text comes from the request (a PDF uploaded this session is never
 * stored), or else is read from the saved Word template.
 */

const body = z.object({ cvText: z.string().max(100_000).optional() });

const system = (english: string) => [
  "You turn a job seeker's CV into their CV evidence bank: a markdown file in a fixed structure that an app later quotes from when it tailors CVs and writes cover letters.",
  "Rules - all of them matter:",
  "- Use ONLY facts the CV states. Never invent or embellish an employer, title, date, number, tool, grade or result.",
  "- Keep everything the CV mentions: every job, project, qualification, certificate, award, publication, language and skill, with every number and date it gives.",
  "- Follow the template's headings and order. Where the template asks for something the CV does not say, keep the template's line in [square brackets] so the user fills it in. Delete template example lines only when the CV gives the real thing.",
  `- Bullets say what the person did, in the past tense for past roles, in plain professional ${english}.`,
  "- Use plain hyphens (-). Never an en dash or an em dash.",
  "- Reply with the markdown file only: no preamble, no closing remarks, no code fence.",
].join("\n");

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "That CV text is too long." }, { status: 400 });

  let cv = parsed.data.cvText?.trim() ?? "";
  if (!cv) {
    const file = cvTemplateInfo().path;
    if (!fs.existsSync(file)) {
      return NextResponse.json({ error: "Upload your CV first - the Your CV step." }, { status: 400 });
    }
    const doc = await extractAnyDocument(path.basename(file), fs.readFileSync(file)).catch(() => null);
    cv = [doc?.headerFooterText, doc?.text].filter((t) => t?.trim()).join("\n\n").trim();
    if (!cv) return NextResponse.json({ error: "Your CV's text could not be read." }, { status: 400 });
  }

  try {
    const provider = await defaultConnection();
    const prompt =
      `The template:\n\n<template>\n${SETUP_FILES.evidence.starter}\n</template>\n\n` +
      `The CV:\n\n<cv>\n${cv}\n</cv>\n\nWrite the evidence bank now.`;
    const { text, model } = await completeOnce(provider, { system: system(englishFor((await getHome(prisma)).country)), prompt, reserve: 8000 });
    const draft = text
      .trim()
      .replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i, "$1")
      .replace(/[–—]/g, "-")
      .trim();
    if (!draft) return NextResponse.json({ error: `${provider.name} returned nothing. Try again, or use another model.` }, { status: 502 });
    return NextResponse.json({ draft, by: `${provider.name}${model && model !== provider.name ? ` (${model})` : ""}` });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: e instanceof CompleteError ? msg : `The model did not answer: ${msg}` }, { status: 400 });
  }
}
