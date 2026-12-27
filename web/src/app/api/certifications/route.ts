import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

const TRACKS = ["FREE", "IT_SUPPORT", "SOFTWARE_CLOUD", "AI_DATA", "CYBER", "OTHER"] as const;
const PHASES = ["NOW", "NEXT", "LATER", "FUTURE"] as const;
const LEVELS = ["FOUNDATION", "ASSOCIATE", "PROFESSIONAL", "EXPERT"] as const;
const STATUSES = [
  "SHORTLIST", "PLANNED", "STUDYING", "BOOKED", "PASSED", "HELD", "DROPPED",
] as const;

function pickEnum<T extends readonly string[]>(list: T, v: unknown, fallback: T[number]) {
  const s = String(v ?? "").toUpperCase();
  return (list as readonly string[]).includes(s) ? (s as T[number]) : fallback;
}

const text = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s.length ? s : null;
};

function url(v: unknown) {
  const s = text(v);
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+/.test(s)) return `https://${s}`;
  return s;
}

/** "CompTIA A+ " -> "comptia-a" - a slug that will not collide with the files. */
function slugify(name: string) {
  const base = name
    .toLowerCase()
    .replace(/\+/g, " plus ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || `cert-${Date.now()}`;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();

  const where: Prisma.CertificationWhereInput = { archived: false };
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { provider: { contains: q, mode: "insensitive" } },
      { code: { contains: q, mode: "insensitive" } },
    ];
  }

  const certifications = await prisma.certification.findMany({
    where,
    select: { id: true, slug: true, name: true, code: true, provider: true, track: true, status: true },
    orderBy: [{ track: "asc" }, { order: "asc" }],
  });
  return NextResponse.json({ certifications });
}

/**
 * Add one by hand.
 *
 * `fromFile` is false, which is what keeps it safe: `cert:seed` only rewrites
 * and archives the certificates that came from the content files, so one they
 * typed here survives every re-seed untouched. Anything worth keeping in the
 * plan for good belongs in content/certifications/*.json instead - this is for
 * the one an employer named yesterday.
 */
export async function POST(req: Request) {
  const body = await req.json();

  const name = String(body.name ?? "").trim();
  if (!name) return NextResponse.json({ error: "A name is required" }, { status: 400 });

  let slug = String(body.slug ?? "").trim() || slugify(name);
  if (await prisma.certification.findUnique({ where: { slug }, select: { id: true } })) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const costGbp =
    body.costGbp === null || body.costGbp === undefined || body.costGbp === ""
      ? null
      : Math.max(0, Math.round(Number(body.costGbp) || 0));

  const certification = await prisma.certification.create({
    data: {
      slug,
      name,
      code: text(body.code),
      provider: String(body.provider ?? "").trim(),
      track: pickEnum(TRACKS, body.track, "OTHER"),
      phase: pickEnum(PHASES, body.phase, "LATER"),
      level: pickEnum(LEVELS, body.level, "FOUNDATION"),
      status: pickEnum(STATUSES, body.status, "SHORTLIST"),
      costGbp,
      costNote: text(body.costNote),
      url: url(body.url),
      whyHim: text(body.whyHim),
      whatItProves: text(body.whatItProves),
      tags: Array.isArray(body.tags) ? body.tags.map((t: unknown) => String(t).trim()).filter(Boolean) : [],
      /* Typed in by hand, so it is not part of the measured catalogue: it has
         no aliases and would score a demand of zero, which would read as a
         verdict rather than as "never scanned". */
      demandCountable: false,
      fromFile: false,
    },
  });

  return NextResponse.json({ certification }, { status: 201 });
}
