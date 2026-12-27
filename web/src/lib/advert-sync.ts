import fs from "fs";
import path from "path";
import type { PrismaClient } from "@prisma/client";
import { SOURCES_DIR } from "./paths";
import { plain, runScript } from "./tasks";

/**
 * Getting what a search wrote into the database, so the Collected adverts screen
 * can show it. Every search writes a file to data/sources; the harvest archive
 * script reads new files into HarvestAdvert. The daily harvest runs it when it
 * finishes, and the screen runs it for any file that is still unread: one from
 * a search run by hand, or from a harvest that ran while the database was off.
 */

/** Harvest files: every .json in data/sources and its subfolders, as paths under it. */
export function harvestFiles(): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(SOURCES_DIR, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else if (e.name.endsWith(".json") && !e.name.startsWith(".")) out.push(r);
    }
  };
  // A fresh install has run no search yet, so there is no folder.
  if (fs.existsSync(SOURCES_DIR)) walk("");
  return out.sort();
}

export async function unreadFiles(db: Pick<PrismaClient, "harvestFile">): Promise<number> {
  const known = new Set((await db.harvestFile.findMany({ select: { name: true } })).map((f) => f.name));
  return harvestFiles().filter((f) => !known.has(f)).length;
}

type Sync = { ok: boolean; error?: string };
const g = globalThis as { __waypointAdvertSync?: Promise<Sync> };

/** Read the new files in. Asked twice at once, both callers wait for the one run. */
export function syncAdverts(): Promise<Sync> {
  return (g.__waypointAdvertSync ??= runScript("harvest-archive", ["--no-backup"], 15 * 60_000)
    .then((r) => (r.ok ? { ok: true } : { ok: false, error: plain(r.output).split("\n").filter(Boolean).pop()?.slice(0, 300) }))
    .finally(() => (g.__waypointAdvertSync = undefined)));
}
