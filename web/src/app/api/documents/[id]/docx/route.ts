import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { letterMarkdownToDocx } from "@/lib/letter-docx";
import { documentName, getProfile } from "@/lib/profile";


export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Download a stored cover letter as a Word document.
 *
 * The .docx is generated on request rather than stored, so it always reflects
 * the latest version of the letter. Styling is inherited from the CV template,
 * which is why a letter downloaded here matches a CV built by `cv:build`.
 *
 * Only cover letters are offered: a tailored CV has to keep the v3 layout, and
 * that comes from `npm run cv:build` driven by the job's cv-recipe.json, not
 * from rendering markdown.
 */
export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;

  const doc = await prisma.document.findUnique({
    where: { id },
    include: { job: { select: { company: true } } },
  });
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (doc.kind !== "cover-letter") {
    return NextResponse.json(
      { error: `Only cover letters can be downloaded as .docx (this is "${doc.kind}").` },
      { status: 400 },
    );
  }

  let buf: Buffer;
  try {
    buf = letterMarkdownToDocx(doc.content);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not build the document";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  const { name } = await getProfile(prisma);
  const filename = documentName(name, "Cover_Letter", doc.job.company || "Application");

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(buf.length),
      "Cache-Control": "no-store",
    },
  });
}
