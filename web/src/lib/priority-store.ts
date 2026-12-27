import type { Prisma, PrismaClient } from "@prisma/client";
import type { PriorityFile } from "./priority";

/**
 * The Apply next list lives in the database, as one AppState row rewritten whole.
 * It used to be data/priority.json in git; it moved on 2026-11-02 so the repo can
 * go public with no job data in it. One module owns the key so the dashboard and
 * `npm run priority:set` cannot drift apart.
 */
export const PRIORITY_KEY = "priority";

export async function loadPriority(db: PrismaClient): Promise<PriorityFile | null> {
  const row = await db.appState.findUnique({ where: { key: PRIORITY_KEY } });
  return row ? (row.value as unknown as PriorityFile) : null;
}

export async function savePriority(db: PrismaClient, file: PriorityFile): Promise<void> {
  const value = file as unknown as Prisma.InputJsonValue;
  await db.appState.upsert({ where: { key: PRIORITY_KEY }, create: { key: PRIORITY_KEY, value }, update: { value } });
}
