import { randomUUID } from "crypto";
import type { JobTrack, Prisma, PrismaClient, Status } from "@prisma/client";
import { APPLIED_STATUSES, STATUS_META } from "./constants";
import { priorityLive } from "./priority";
import { loadPriority } from "./priority-store";
import type { KeepReason, TidyJob } from "./tidy";
import { removeUploads } from "./uploads";

/**
 * Changing many jobs at once from the board, and undoing it (2026-12-26): their
 * status, their pin, their side, or deleting them.
 *
 * Each job's own timeline records a status move, with the status it came from and a
 * batch id, so a whole batch can be undone even after the page is closed - and undone
 * to the status each job really had.
 */
const LAST_KEY = "last-archive";

/** The most one request may name. A side of the board holds far fewer. */
export const BULK_MAX = 5000;

export type LastArchive = { batch: string; at: string; count: number };

/** What a status move writes on the timeline. `appliedAt` is there when the move set that date. */
type Move = { from?: Status; to?: Status; batch?: string; appliedAt?: string };

const move = (from: Status, to: Status) => `${STATUS_META[from].label} → ${STATUS_META[to].label}`;

function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const row of rows) {
    const group = out.get(key(row));
    if (group) group.push(row);
    else out.set(key(row), [row]);
  }
  return out;
}

/**
 * Move jobs to one status, by the same rules as the job page: the first move into any
 * applied status sets the applied date. `onlyNew` is for Tidy up, whose list may have
 * been open for a while: a job applied to in the meantime is left alone.
 */
export async function setStatus(db: PrismaClient, ids: string[], to: Status, { onlyNew = false } = {}) {
  const batch = randomUUID();
  const now = new Date();
  const count = await db.$transaction(
    async (tx) => {
      const rows = await tx.job.findMany({
        where: { id: { in: ids }, AND: [{ status: { not: to } }, onlyNew ? { status: "NEW" } : {}] },
        select: { id: true, status: true, track: true, appliedAt: true },
      });
      const moved: Prisma.ActivityCreateManyInput[] = [];
      for (const group of groupBy(rows, (r) => `${r.status} ${r.appliedAt === null}`).values()) {
        const from = group[0].status;
        const dated = APPLIED_STATUSES.includes(to) && group[0].appliedAt === null;
        // The status again, so a job changed since it was read is not swept up.
        const done = await tx.job.updateManyAndReturn({
          where: { id: { in: group.map((r) => r.id) }, status: from },
          data: { status: to, ...(dated ? { appliedAt: now } : {}) },
          select: { id: true },
        });
        const meta: Move = { from, to, batch, ...(dated ? { appliedAt: now.toISOString() } : {}) };
        for (const { id } of done) moved.push({ jobId: id, type: "STATUS_CHANGED", message: move(from, to), meta });
      }
      if (!moved.length) return 0;
      await tx.activity.createMany({ data: moved });

      if (to === "ARCHIVED") {
        const last: LastArchive = { batch, at: now.toISOString(), count: moved.length };
        const row = await tx.appState.findUnique({ where: { key: LAST_KEY } });
        const value = { ...(row?.value as Prisma.JsonObject | undefined), [rows[0].track]: last };
        await tx.appState.upsert({ where: { key: LAST_KEY }, create: { key: LAST_KEY, value }, update: { value } });
      }
      return moved.length;
    },
    { timeout: 30_000 },
  );
  return { count, batch };
}

const inBatch = (batch: string) =>
  ({ type: "STATUS_CHANGED", meta: { path: ["batch"], equals: batch } }) satisfies Prisma.ActivityWhereInput;

/**
 * Undo one batch of status moves, or take named jobs out of the archive. A job goes
 * back to the status it came from, or New when nothing recorded it.
 */
export async function restoreJobs(db: PrismaClient, which: { ids: string[] } | { batch: string }) {
  const count = await db.$transaction(
    async (tx) => {
      const jobs = await tx.job.findMany({
        where: "ids" in which ? { id: { in: which.ids }, status: "ARCHIVED" } : { activities: { some: inBatch(which.batch) } },
        select: {
          id: true,
          status: true,
          activities: { where: { type: "STATUS_CHANGED" }, orderBy: { createdAt: "desc" }, take: 1, select: { meta: true } },
        },
      });

      const plan = jobs.flatMap((job) => {
        const last = (job.activities[0]?.meta ?? {}) as Move;
        const recorded = last.to === job.status && last.from && last.from !== job.status && last.from in STATUS_META;
        // Moved again since the batch: that later choice stands.
        if ("batch" in which && (last.batch !== which.batch || !recorded)) return [];
        return [{ id: job.id, from: job.status, to: (recorded ? last.from : "NEW") as Status, appliedAt: last.appliedAt }];
      });

      const moved: Prisma.ActivityCreateManyInput[] = [];
      for (const group of groupBy(plan, (p) => `${p.from} ${p.to}`).values()) {
        const { from, to } = group[0];
        const done = await tx.job.updateManyAndReturn({
          where: { id: { in: group.map((p) => p.id) }, status: from },
          data: { status: to },
          select: { id: true },
        });
        for (const { id } of done) moved.push({ jobId: id, type: "STATUS_CHANGED", message: move(from, to), meta: { from, to } });
      }
      if (!moved.length) return 0;
      await tx.activity.createMany({ data: moved });
      // An applied date the batch itself set goes with it. One the user has changed since stays.
      for (const [at, group] of groupBy(plan.filter((p) => p.appliedAt), (p) => p.appliedAt!)) {
        await tx.job.updateMany({ where: { id: { in: group.map((p) => p.id) }, appliedAt: new Date(at) }, data: { appliedAt: null } });
      }
      return moved.length;
    },
    { timeout: 30_000 },
  );
  return { count };
}

/** Pin or unpin. The ids it changed come back, so an undo touches only those. */
export async function setPinned(db: PrismaClient, ids: string[], pinned: boolean) {
  const done = await db.job.updateManyAndReturn({ where: { id: { in: ids }, pinned: !pinned }, data: { pinned }, select: { id: true } });
  return { count: done.length, ids: done.map((j) => j.id) };
}

/** Move jobs between IT and Other jobs. A Jobs Abroad job stays where it is, as on its own page. */
export async function setTrack(db: PrismaClient, ids: string[], track: "IT" | "OTHER") {
  return db.$transaction(async (tx) => {
    const done = await tx.job.updateManyAndReturn({
      where: { id: { in: ids }, track: track === "IT" ? "OTHER" : "IT" },
      data: { track },
      select: { id: true },
    });
    const message = track === "OTHER" ? "Moved to Other jobs" : "Moved to IT";
    await tx.activity.createMany({ data: done.map(({ id }) => ({ jobId: id, type: "FIELD_UPDATED" as const, message })) });
    return { count: done.length, ids: done.map((j) => j.id) };
  });
}

/** What deleting these jobs would take with them, for the confirmation to say. */
export async function weighJobs(db: PrismaClient, ids: string[]) {
  const mine = { jobId: { in: ids } };
  const [files, letters, prep, notes] = await Promise.all([
    db.attachment.count({ where: mine }),
    db.document.count({ where: mine }),
    db.practiceDeck.count({ where: mine }),
    db.job.count({ where: { id: { in: ids }, AND: [{ notesText: { not: null } }, { notesText: { not: "" } }] } }),
  ]);
  return { files, letters, prep, notes };
}

/** For good: the rows, what hangs off them, and the uploaded files on disk. */
export async function deleteJobs(db: PrismaClient, ids: string[]) {
  const found = await db.job.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const { count } = await db.job.deleteMany({ where: { id: { in: found.map((j) => j.id) } } });
  for (const { id } of found) await removeUploads(id);
  return { count };
}

/** This side's latest batch, while any of it is still in the archive. */
async function lastArchive(db: PrismaClient, track: JobTrack): Promise<LastArchive | null> {
  const row = await db.appState.findUnique({ where: { key: LAST_KEY } });
  const last = (row?.value as Partial<Record<JobTrack, LastArchive>> | undefined)?.[track];
  if (!last) return null;
  const count = await db.job.count({ where: { status: "ARCHIVED", activities: { some: inBatch(last.batch) } } });
  return count ? { ...last, count } : null;
}

/**
 * Every New job on one side for Tidy up to choose from, best match first, with the
 * ones it must never suggest marked: pinned, on the Apply next list, or worked on.
 */
export async function tidyList(db: PrismaClient, track: JobTrack): Promise<{ jobs: TidyJob[]; last: LastArchive | null }> {
  const [rows, priority, last] = await Promise.all([
    db.job.findMany({
      where: { track, status: "NEW" },
      select: {
        id: true, title: true, company: true, fitScore: true, postedAt: true, discoveredAt: true, closingAt: true,
        status: true, pinned: true, notesText: true, hasAssignment: true,
        _count: {
          select: { attachments: true, documents: true, contacts: true, research: true, practiceDecks: true, practiceDeckLinks: true },
        },
      },
      orderBy: [{ fitScore: { sort: "desc", nulls: "last" } }, { discoveredAt: "desc" }],
    }),
    loadPriority(db),
    lastArchive(db, track),
  ]);
  const next = new Set(priority?.items.map((i) => i.jobId));

  const keep = (j: (typeof rows)[number]): KeepReason | null => {
    if (j.pinned) return "pinned";
    if (next.has(j.id) && priorityLive(j)) return "next";
    return j.hasAssignment || j.notesText?.trim() || Object.values(j._count).some(Boolean) ? "work" : null;
  };
  return {
    jobs: rows.map((j) => ({
      id: j.id,
      title: j.title,
      company: j.company,
      fitScore: j.fitScore,
      listedAt: (j.postedAt ?? j.discoveredAt).toISOString(),
      posted: j.postedAt !== null,
      closingAt: j.closingAt?.toISOString() ?? null,
      keep: keep(j),
    })),
    last,
  };
}
