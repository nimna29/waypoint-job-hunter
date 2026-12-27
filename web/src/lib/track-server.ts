import { cookies } from "next/headers";
import type { JobTrack } from "@prisma/client";
import { TRACK_COOKIE, parseTrack } from "./track";

/** The side of the search the dashboard switch is on. IT when nothing is set. */
export async function currentTrack(): Promise<JobTrack> {
  return parseTrack((await cookies()).get(TRACK_COOKIE)?.value);
}
