import { NextResponse } from "next/server";
import { z } from "zod";
import { BULK_MAX, deleteJobs, restoreJobs, setPinned, setStatus, setTrack, tidyList, weighJobs } from "@/lib/bulk-jobs";
import { STATUS_ORDER } from "@/lib/constants";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const Track = z.enum(["IT", "OTHER", "ABROAD"]);
const ids = z.array(z.string().min(1).max(64)).min(1).max(BULK_MAX).transform((list) => [...new Set(list)]);

const Body = z.union([
  z.object({ action: z.literal("status"), ids, status: z.enum(STATUS_ORDER), onlyNew: z.boolean().optional() }),
  z.object({ action: z.literal("restore"), ids }),
  z.object({ action: z.literal("restore"), batch: z.uuid() }),
  z.object({ action: z.literal("pin"), ids, pinned: z.boolean() }),
  z.object({ action: z.literal("track"), ids, track: z.enum(["IT", "OTHER"]) }),
  z.object({ action: z.literal("weigh"), ids }),
  z.object({ action: z.literal("delete"), ids }),
]);

/** The New jobs on one side, for the Tidy up window - see lib/bulk-jobs.ts. */
export async function GET(req: Request) {
  const track = Track.safeParse(new URL(req.url).searchParams.get("track"));
  if (!track.success) return NextResponse.json({ error: "track must be IT, OTHER or ABROAD" }, { status: 400 });
  return NextResponse.json(await tidyList(prisma, track.data));
}

/** One change to many jobs, from the bar under the board. */
export async function POST(req: Request) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Say which jobs, and what to do with them." }, { status: 400 });
  const b = body.data;
  const run = () => {
    switch (b.action) {
      case "status": return setStatus(prisma, b.ids, b.status, { onlyNew: b.onlyNew });
      case "restore": return restoreJobs(prisma, b);
      case "pin": return setPinned(prisma, b.ids, b.pinned);
      case "track": return setTrack(prisma, b.ids, b.track);
      case "weigh": return weighJobs(prisma, b.ids);
      case "delete": return deleteJobs(prisma, b.ids);
    }
  };
  return NextResponse.json(await run());
}
