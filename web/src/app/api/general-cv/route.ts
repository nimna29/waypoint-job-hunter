import fs from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { REPO_ROOT } from "@/lib/uploads";
import { prisma } from "@/lib/db";
import { blobStore, docBytes } from "@/lib/storage";
import { cvTemplateInfo } from "@/lib/paths";
import { documentName, getProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

/**
 * The general CV - the one that is not tailored to any posting.
 *
 * Every other CV in this app hangs off a Job, because it was written for that
 * advert and its ATS score only means anything against it. The general CV is
 * the opposite: it is what the user sends to a hiring manager they have approached
 * directly, uploads to Adzuna ApplyIQ or LinkedIn, and hands over when someone
 * asks for "your CV". It belongs to nobody's job record, so it is served from
 * the repo rather than from the database.
 *
 * There are two, since 2026-09-30: the original, which leads with software
 * development, and a cybersecurity one for security roles. The user asked for the
 * second because the first "is more into development side". They are built into
 * `profile/`, and since 2026-11-02 they are served from the vault (the Doc table,
 * `npm run vault -- push`), so the database is the copy that matters and a
 * backup holds them. The file on disk is the fallback for a build that has not
 * been pushed yet.
 *
 * GET                           -> what exists, for the dashboard button's tooltip
 * GET ?download                 -> the development CV
 * GET ?variant=cyber&download   -> the cybersecurity CV
 * GET ?variant=balanced&download -> development and security in equal measure
 * GET ?variant=other&download   -> the Other-jobs CV (warehouse, production, workshop)
 *
 * Before any general CV has been built - a new install, where nobody has
 * written a recipe - the development variant serves the CV template itself:
 * the CV they uploaded in Setup IS their general CV until they build another.
 * The other variants stay hidden until built, as before.
 */

const DIR = path.join(REPO_ROOT, "profile");
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Each general CV: the recipe that builds it, and the file name used when the
 * recipe does not set its own `out`. The real name comes from the recipe, so a
 * user's files keep whatever name they were built under.
 */
const VARIANTS = {
  dev: { fallback: "CV_General.docx", recipe: "general-cv-recipe.json" },
  cyber: { fallback: "CV_General_Cyber.docx", recipe: "general-cyber-cv-recipe.json" },
  /* Development and security given equal weight - for when the role is not known. */
  balanced: { fallback: "CV_General_Balanced.docx", recipe: "general-balanced-cv-recipe.json" },
  /* The Other-jobs CV: warehouse, production and workshop roles. Shown on the
     Other side of the dashboard only, and only once it has been built. */
  other: { fallback: "CV_General_Other.docx", recipe: "general-other-cv-recipe.json" },
} as const;
type Variant = keyof typeof VARIANTS;

/** The recipe's own `out` file name (from disk, else the vault), or the fallback. */
async function fileOf(variant: Variant): Promise<string> {
  const { recipe, fallback } = VARIANTS[variant];
  let text: string | null = null;
  try {
    text = await fs.readFile(path.join(DIR, recipe), "utf8");
  } catch {
    const doc = await prisma.doc.findUnique({ where: { path: `profile/${recipe}` } }).catch(() => null);
    text = doc && !doc.deletedAt ? doc.text : null;
  }
  try {
    const out = text ? (JSON.parse(text) as { out?: unknown }).out : null;
    // A bare file name only - never a path out of profile/.
    if (typeof out === "string" && out.endsWith(".docx") && path.basename(out) === out) return out;
  } catch {
    /* not JSON - use the fallback */
  }
  return fallback;
}

function variantOf(req: Request): Variant | null {
  const v = new URL(req.url).searchParams.get("variant") ?? "dev";
  return v in VARIANTS ? (v as Variant) : null;
}

/** The vault copy, unless the file on disk is newer (built but not pushed yet). */
async function fromVault(file: string) {
  const doc = await prisma.doc.findUnique({ where: { path: `profile/${file}` } }).catch(() => null);
  if (!doc || doc.deletedAt) return null;
  try {
    const s = await fs.stat(path.join(DIR, file));
    if (s.size !== doc.size || s.mtime > doc.updatedAt) return null;
  } catch {
    /* not on disk - the vault is all there is */
  }
  return doc;
}

/** The uploaded CV template, standing in for an unbuilt general CV - development variant only. */
async function templateStandIn(variant: Variant) {
  if (variant !== "dev") return null;
  const { path: p } = cvTemplateInfo();
  if (!existsSync(p)) return null;
  const { name } = await getProfile(prisma);
  return { path: p, filename: documentName(name, "CV", "") };
}

async function stat(variant: Variant) {
  const { recipe } = VARIANTS[variant];
  const file = await fileOf(variant);
  const doc = await fromVault(file);
  if (doc) {
    return { present: true as const, source: "built" as const, variant, recipe, filename: file, bytes: doc.size, at: doc.updatedAt.toISOString() };
  }
  try {
    const s = await fs.stat(path.join(DIR, file));
    return { present: true as const, source: "built" as const, variant, recipe, filename: file, bytes: s.size, at: s.mtime.toISOString() };
  } catch {
    const t = await templateStandIn(variant);
    if (t) {
      const s = await fs.stat(t.path);
      return { present: true as const, source: "template" as const, variant, recipe, filename: t.filename, bytes: s.size, at: s.mtime.toISOString() };
    }
    return { present: false as const, source: null, variant, recipe, filename: file, bytes: 0, at: null };
  }
}

export async function GET(req: Request) {
  const variant = variantOf(req);
  if (!variant) {
    return NextResponse.json(
      { error: `Unknown variant. Use one of: ${Object.keys(VARIANTS).join(", ")}` },
      { status: 400 },
    );
  }
  const { recipe } = VARIANTS[variant];
  const FILE = await fileOf(variant);

  const wantsFile = new URL(req.url).searchParams.has("download");
  if (!wantsFile) return NextResponse.json(await stat(variant));

  let bytes: Buffer;
  try {
    const doc = await fromVault(FILE);
    const stored = doc ? await docBytes(blobStore(prisma), doc) : null;
    bytes = stored ?? (await fs.readFile(path.join(DIR, FILE)));
  } catch {
    const t = await templateStandIn(variant);
    if (t) return send(await fs.readFile(t.path), t.filename);
    return NextResponse.json(
      {
        error:
          "This general CV has not been built yet. Run: " +
          `cd web && npm run cv:build -- --recipe ../profile/${recipe}`,
      },
      { status: 404 },
    );
  }

  return send(bytes, FILE);
}

function send(bytes: Buffer, filename: string) {
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": DOCX,
      "Content-Length": String(bytes.length),
      "Content-Disposition": `attachment; filename="${filename.replace(/["\\\r\n]/g, "_")}"`,
      "Cache-Control": "no-store",
    },
  });
}
