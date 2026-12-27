import { NextResponse } from "next/server";
import { z } from "zod";
import { privateHost } from "@/lib/advert-url";
import { readPosting } from "@/lib/posting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/jobs/enrich { url } - read a job posting, for the Add job dialog's
 * "Fill from the link" (2026-11-22, queue item 9: every CLI workflow a user
 * needs gets a control in the app). The same reader as `npm run enrich --
 * --url`: schema.org JobPosting first - title, employer, location, salary,
 * dates, the closing date and the full description - else the page's text.
 *
 * Nothing is saved: the dialog fills its empty fields and the user saves.
 *
 * Only public addresses. The request guard already stops another website from
 * calling this; refusing local and private addresses as well means it can
 * never be used to look inside the user's own network.
 */

const body = z.object({ url: z.string().trim().url().max(2000) });

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Paste the full link, starting https://" }, { status: 400 });
  const url = new URL(parsed.data.url);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return NextResponse.json({ error: "Only http and https links can be read." }, { status: 400 });
  }
  if (privateHost(url.hostname)) {
    return NextResponse.json({ error: "That is an address on your own computer or network, not a job posting." }, { status: 400 });
  }

  const r = await readPosting(url.toString());
  if (!r.ok) {
    return NextResponse.json({
      ok: false,
      kind: r.kind,
      error:
        r.kind === "BLOCKED"
          ? "That site does not let the app read its pages. Fill in what you can, save, then upload the posting as a PDF on the job page."
          : r.kind === "GONE"
            ? "The posting is gone - the employer has probably taken it down."
            : `The page could not be read (${r.why}).`,
    });
  }
  return NextResponse.json({ ok: true, ...r.posting });
}
