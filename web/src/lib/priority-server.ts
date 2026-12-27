import type { JobTrack } from "@prisma/client";
import { prisma } from "./db";
import { loadPriority } from "./priority-store";
import type { PriorityFile, PriorityNote } from "./priority";

/** Written by `npm run priority:set` (scripts/set-priority.ts), held in AppState. */
export async function readPriority(): Promise<PriorityFile | null> {
  try {
    return await loadPriority(prisma);
  } catch {
    return null;
  }
}

/** One side's list as id -> rank, group and reason. Rank counts from 1 per side. */
export function priorityNotes(file: PriorityFile | null, track: JobTrack): Record<string, PriorityNote> {
  const notes: Record<string, PriorityNote> = {};
  let rank = 0;
  for (const item of file?.items ?? []) {
    if (item.track !== track || notes[item.jobId]) continue;
    notes[item.jobId] = { rank: ++rank, group: item.group, why: item.why };
  }
  return notes;
}
