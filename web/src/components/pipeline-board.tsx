"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search, X, GraduationCap, Pin, ChevronRight, ChevronLeft, Loader2,
  CalendarClock, FileWarning, MoveRight, Check, ExternalLink,
} from "lucide-react";
import type { Status, ExperienceLevel } from "@prisma/client";
import { STATUS_ORDER, STATUS_META, LEVEL_META, ENTRY_LEVELS } from "@/lib/constants";
import { FitScore, Chip, Button } from "./ui";
import { useNavigation, ProgressLink } from "./navigation-progress";
import { PopoverMenu } from "./popover-menu";

const selectCls =
  "h-8 rounded-control border border-line bg-surface-2 px-2 text-xs text-fg-muted outline-none transition hover:border-line-2 focus:border-accent/70";
import { cn, formatSalary, relativeDays } from "@/lib/utils";
import { daysLeft } from "@/lib/dates";

/**
 * The board only needs a flat, already-serialised slice of each job - dates as
 * ISO strings, "needs a PDF" resolved on the server - so nothing here has to
 * import Prisma helpers or re-derive board rules in the browser.
 */
export type PipelineJob = {
  id: string;
  title: string;
  company: string;
  location: string;
  applyUrl: string | null;
  status: Status;
  fitScore: number | null;
  provisional: boolean;
  pinned: boolean;
  experienceLevel: ExperienceLevel;
  needsPdf: boolean;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  salaryRaw: string | null;
  postedAt: string | null;
  closingAt: string | null;
};

type SortKey = "fit" | "posted" | "closing" | "company";

const COLLAPSE_KEY = "pipeline.collapsed.v1";
const COLUMN_W = 296;

/* ------------------------------------------------------------------ board */

export function PipelineBoard({ jobs }: { jobs: PipelineJob[] }) {
  const router = useRouter();

  /* Optimistic moves. A drop repaints the card immediately and the PATCH
     catches up; once router.refresh() lands, the override simply agrees with
     the server instead of fighting it. */
  const [moved, setMoved] = useState<Record<string, Status>>({});
  const [saving, setSaving] = useState<Record<string, true>>({});
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<Status | null>(null);

  const [q, setQ] = useState("");
  const [entryOnly, setEntryOnly] = useState(false);
  const [needsPdfOnly, setNeedsPdfOnly] = useState(false);
  const [minFit, setMinFit] = useState(0);
  const [sort, setSort] = useState<SortKey>("fit");

  const [collapsed, setCollapsed] = useState<Partial<Record<Status, boolean>>>({});
  const [ready, setReady] = useState(false);

  // Collapsed columns are a per-machine preference, so they load after mount
  // rather than from the server - the first paint has to match the server HTML.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(COLLAPSE_KEY);
      setCollapsed(raw ? JSON.parse(raw) : { ARCHIVED: true });
    } catch {
      setCollapsed({ ARCHIVED: true });
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(COLLAPSE_KEY, JSON.stringify(collapsed));
    } catch {
      /* private mode - the board still works, it just forgets */
    }
  }, [collapsed, ready]);

  const statusOf = useCallback(
    (job: PipelineJob) => moved[job.id] ?? job.status,
    [moved],
  );

  /* ------------------------------------------------------------ filtering */

  const needle = q.trim().toLowerCase();
  const matches = useCallback(
    (job: PipelineJob) => {
      if (needle && !`${job.title} ${job.company} ${job.location}`.toLowerCase().includes(needle)) {
        return false;
      }
      if (entryOnly && !ENTRY_LEVELS.includes(job.experienceLevel)) return false;
      if (needsPdfOnly && !job.needsPdf) return false;
      if (minFit > 0 && (job.fitScore ?? -1) < minFit) return false;
      return true;
    },
    [needle, entryOnly, needsPdfOnly, minFit],
  );

  const byStatus = useMemo(() => {
    const rank: Record<SortKey, (a: PipelineJob, b: PipelineJob) => number> = {
      fit: (a, b) => (b.fitScore ?? -1) - (a.fitScore ?? -1),
      posted: (a, b) => (b.postedAt ?? "").localeCompare(a.postedAt ?? ""),
      // Soonest deadline first; jobs with no closing date sink to the bottom.
      closing: (a, b) => (a.closingAt ?? "9999").localeCompare(b.closingAt ?? "9999"),
      company: (a, b) => a.company.localeCompare(b.company),
    };
    const out = {} as Record<Status, { shown: PipelineJob[]; total: number }>;
    for (const s of STATUS_ORDER) out[s] = { shown: [], total: 0 };
    for (const job of jobs) {
      const s = statusOf(job);
      out[s].total += 1;
      if (matches(job)) out[s].shown.push(job);
    }
    for (const s of STATUS_ORDER) {
      out[s].shown.sort((a, b) => Number(b.pinned) - Number(a.pinned) || rank[sort](a, b));
    }
    return out;
  }, [jobs, statusOf, matches, sort]);

  const shownTotal = STATUS_ORDER.reduce((n, s) => n + byStatus[s].shown.length, 0);
  const hidden = jobs.length - shownTotal;
  const hasFilters = Boolean(needle) || entryOnly || needsPdfOnly || minFit > 0;

  /* --------------------------------------------------------------- moving */

  const move = useCallback(
    async (id: string, next: Status) => {
      const job = jobs.find((j) => j.id === id);
      if (!job || statusOf(job) === next) return;
      setMoved((m) => ({ ...m, [id]: next }));
      setSaving((s) => ({ ...s, [id]: true }));
      try {
        const res = await fetch(`/api/jobs/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: next }),
        });
        if (!res.ok) throw new Error("save failed");
        router.refresh();
      } catch {
        // Put the card back where it was rather than lying about the save.
        setMoved((m) => {
          const rest = { ...m };
          delete rest[id];
          return rest;
        });
      } finally {
        setSaving((s) => {
          const rest = { ...s };
          delete rest[id];
          return rest;
        });
      }
    },
    [jobs, statusOf, router],
  );

  /* --------------------------------------------- the two synced scrollbars */

  const boardRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const [contentW, setContentW] = useState(0);
  const [viewportW, setViewportW] = useState(0);

  // Mirror one scroller onto the other. Assigning scrollLeft fires a scroll
  // event on the target, but by then the values already agree, so the echo
  // stops on its own and there is no need for a "who moved first" flag.
  const mirror = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (!from || !to) return;
    if (to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft;
  };

  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const measure = () => {
      setContentW(el.scrollWidth);
      setViewportW(el.clientWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    return () => ro.disconnect();
  }, [collapsed, shownTotal]);

  const overflowing = contentW > viewportW + 1;

  /* Dragging a card towards a column that is off-screen needs the board to
     follow the cursor - HTML5 drag-and-drop does not scroll containers. */
  const edgeScroll = (e: React.DragEvent) => {
    const el = boardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const edge = 100;
    if (e.clientX < r.left + edge) el.scrollLeft -= 20;
    else if (e.clientX > r.right - edge) el.scrollLeft += 20;
    mirror(el, railRef.current);
  };

  const scrollBy = (dx: number) => {
    boardRef.current?.scrollBy({ left: dx, behavior: "smooth" });
  };

  /* ------------------------------------------------------------------- ui */

  return (
    <div className="space-y-3">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-panel border border-line bg-surface px-3 py-2.5">
        <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
          <Search
            size={14}
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint"
          />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            type="search"
            aria-label="Filter the board by title, company or location"
            placeholder="Filter the board…"
            className="h-8 w-full rounded-control border border-line bg-surface-2 pl-8 pr-2 text-xs text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70"
          />
        </div>

        <Toggle
          on={entryOnly}
          onClick={() => setEntryOnly((v) => !v)}
          tone="teal"
          title="Internships, graduate schemes, entry level and junior roles only"
        >
          <GraduationCap size={12} /> Entry level
        </Toggle>

        <Toggle
          on={needsPdfOnly}
          onClick={() => setNeedsPdfOnly((v) => !v)}
          tone="orange"
          title="Jobs whose posting could not be read - save the page as a PDF and upload it"
        >
          <FileWarning size={12} /> Needs a PDF
        </Toggle>

        <select
          value={minFit}
          onChange={(e) => setMinFit(Number(e.target.value))}
          aria-label="Minimum fit score"
          className={selectCls}
        >
          <option value={0}>Any fit</option>
          <option value={6}>Fit ≥ 6.0</option>
          <option value={7}>Fit ≥ 7.0</option>
          <option value={8}>Fit ≥ 8.0</option>
        </select>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          aria-label="Sort cards by"
          className={selectCls}
        >
          <option value="fit">Sort: best fit</option>
          <option value="posted">Sort: newest posted</option>
          <option value="closing">Sort: closing soonest</option>
          <option value="company">Sort: company</option>
        </select>

        {hasFilters && (
          <Button
            onClick={() => {
              setQ("");
              setEntryOnly(false);
              setNeedsPdfOnly(false);
              setMinFit(0);
            }}
          >
            <X size={12} aria-hidden /> Reset
          </Button>
        )}

        <div className="ml-auto flex items-center gap-2 text-2xs text-fg-subtle">
          {hidden > 0 && <span>{hidden} hidden by filters</span>}
          <span className="tabular-nums">{shownTotal} shown</span>
          {overflowing && (
            <div className="flex overflow-hidden rounded-md border border-line">
              <button
                onClick={() => scrollBy(-COLUMN_W * 2)}
                title="Scroll left"
                aria-label="Scroll the board left"
                className="px-1.5 py-1 text-fg-subtle transition hover:bg-white/5 hover:text-fg"
              >
                <ChevronLeft size={13} aria-hidden />
              </button>
              <button
                onClick={() => scrollBy(COLUMN_W * 2)}
                title="Scroll right"
                aria-label="Scroll the board right"
                className="px-1.5 py-1 text-fg-subtle transition hover:bg-white/5 hover:text-fg"
              >
                <ChevronRight size={13} aria-hidden />
              </button>
            </div>
          )}
        </div>
      </div>

      {/*
        The scrollbar above the board. The columns are tall enough that the
        real one at the bottom sits off-screen whenever you are looking at a
        card, so this rail carries a spacer the exact width of the board and
        the two are kept in step in both directions.
      */}
      {overflowing && (
        <div
          ref={railRef}
          onScroll={() => mirror(railRef.current, boardRef.current)}
          className="overflow-x-auto overflow-y-hidden"
          aria-hidden
        >
          <div style={{ width: contentW }} className="h-px" />
        </div>
      )}

      {/* the board */}
      <div
        ref={boardRef}
        onScroll={() => mirror(boardRef.current, railRef.current)}
        onDragOver={edgeScroll}
        className="flex gap-3 overflow-x-auto pb-3"
      >
        {STATUS_ORDER.map((status) => {
          const meta = STATUS_META[status];
          const { shown, total } = byStatus[status];
          const isCollapsed = collapsed[status] ?? false;

          const dropProps = {
            onDragOver: (e: React.DragEvent) => {
              if (!dragId) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setDropTarget(status);
            },
            onDragLeave: () => setDropTarget((t) => (t === status ? null : t)),
            onDrop: (e: React.DragEvent) => {
              e.preventDefault();
              const id = e.dataTransfer.getData("text/job-id") || dragId;
              setDropTarget(null);
              setDragId(null);
              if (id) void move(id, status);
            },
          };

          if (isCollapsed) {
            return (
              <div
                key={status}
                {...dropProps}
                onClick={() => setCollapsed((c) => ({ ...c, [status]: false }))}
                title={`${meta.label} - click to expand`}
                className={cn(
                  "flex w-11 shrink-0 cursor-pointer flex-col items-center gap-3 rounded-xl border py-3 transition",
                  dropTarget === status
                    ? "border-sky-500/70 bg-sky-500/10"
                    : "border-line bg-surface/60 hover:border-line-2",
                )}
              >
                <span className={cn("h-2 w-2 shrink-0 rounded-full", meta.dot)} />
                <span className="rounded bg-white/5 px-1 text-2xs tabular-nums text-fg-subtle">
                  {total}
                </span>
                <span
                  className="whitespace-nowrap text-2xs font-semibold text-fg-subtle"
                  style={{ writingMode: "vertical-rl" }}
                >
                  {meta.label}
                </span>
              </div>
            );
          }

          return (
            <div
              key={status}
              {...dropProps}
              style={{ width: COLUMN_W }}
              className={cn(
                "flex shrink-0 flex-col rounded-xl border transition",
                dropTarget === status
                  ? "border-sky-500/70 bg-sky-500/[0.06]"
                  : "border-line bg-white/[0.012]",
              )}
            >
              <div className="flex items-center gap-2 rounded-t-xl border-b border-line bg-surface px-2.5 py-2">
                <span className={cn("h-2 w-2 shrink-0 rounded-full", meta.dot)} />
                <h2 className="truncate text-xs font-semibold text-fg">{meta.label}</h2>
                <span className="ml-auto shrink-0 rounded bg-white/5 px-1.5 text-2xs tabular-nums text-fg-subtle">
                  {shown.length === total ? total : `${shown.length}/${total}`}
                </span>
                <button
                  onClick={() => setCollapsed((c) => ({ ...c, [status]: true }))}
                  title="Collapse this column"
                  aria-label={"Collapse the " + meta.label + " column"}
                  className="shrink-0 rounded text-fg-faint transition hover:text-fg"
                >
                  <ChevronLeft size={13} aria-hidden />
                </button>
              </div>

              <div className="max-h-[calc(100vh-290px)] min-h-[120px] space-y-2 overflow-y-auto p-2">
                {shown.map((job) => (
                  <JobCard
                    key={job.id}
                    job={job}
                    status={statusOf(job)}
                    saving={Boolean(saving[job.id])}
                    dragging={dragId === job.id}
                    onDragStart={(e) => {
                      setDragId(job.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/job-id", job.id);
                      e.dataTransfer.setData("text/plain", job.title);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDropTarget(null);
                    }}
                    onMove={(next) => void move(job.id, next)}
                  />
                ))}

                {shown.length === 0 && (
                  <div className="rounded-lg border border-dashed border-line px-3 py-7 text-center text-2xs text-fg-faint">
                    {total > 0 ? `${total} hidden by filters` : dragId ? "Drop here" : "Empty"}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="px-1 text-2xs text-fg-faint">
        Drag a card to another column to change its status, or use the{" "}
        <MoveRight size={11} className="-mt-0.5 inline" /> button on the card. Click a card to open
        it.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------- card */

function JobCard({
  job,
  status,
  saving,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
}: {
  job: PipelineJob;
  status: Status;
  saving: boolean;
  dragging: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onMove: (next: Status) => void;
}) {
  const router = useRouter();
  const { run } = useNavigation();
  const [menu, setMenu] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const href = `/jobs/${job.id}`;
  const salary = formatSalary(job);
  const level = LEVEL_META[job.experienceLevel];

  // Closing dates are the one thing on this board that expire, so anything
  // inside a week is called out in amber and anything past due in red.
  const daysToClose = daysLeft(job.closingAt);

  function open(e: React.MouseEvent) {
    const target = e.target as HTMLElement;
    if (target.closest("a, button")) return;
    if (window.getSelection()?.toString()) return;
    if (e.metaKey || e.ctrlKey) {
      window.open(href, "_blank", "noopener");
      return;
    }
    run("card", () => router.push(href));
  }

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={open}
      className={cn(
        "group relative cursor-pointer rounded-lg border border-line bg-surface p-2.5 transition",
        "hover:border-sky-500/40 hover:bg-white/[0.03] active:cursor-grabbing",
        dragging && "opacity-40",
        saving && "opacity-60",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <ProgressLink
          href={href}
          draggable={false}
          className="line-clamp-2 text-xs font-medium leading-snug text-fg transition group-hover:text-sky-300"
        >
          {job.pinned && <Pin size={11} className="-mt-0.5 mr-1 inline text-amber-400" />}
          {job.title}
        </ProgressLink>
        <div className="flex shrink-0 items-center gap-1">
          {saving ? (
            <Loader2 size={12} className="animate-spin text-sky-400" />
          ) : (
            <FitScore score={job.fitScore} provisional={job.provisional} size="sm" />
          )}
        </div>
      </div>

      <p className="mt-1 truncate text-2xs text-fg-subtle">{job.company || "-"}</p>
      <p className="mt-0.5 truncate text-2xs text-fg-faint">
        {job.location || "-"} · {relativeDays(job.postedAt)}
      </p>

      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {salary !== "-" && <Chip className="bg-white/5 text-fg-subtle ring-white/10">{salary}</Chip>}
        {job.experienceLevel !== "UNKNOWN" && <Chip className={level.chip}>{level.short}</Chip>}
        {job.needsPdf && (
          <Chip
            className="bg-orange-500/15 text-orange-300 ring-orange-500/30"
            title="The posting could not be read - save the page as a PDF and upload it under Files"
          >
            <FileWarning size={10} /> needs PDF
          </Chip>
        )}
        {daysToClose != null && daysToClose <= 7 && (
          <Chip
            className={
              daysToClose < 0
                ? "bg-red-500/15 text-red-300 ring-red-500/30"
                : "bg-amber-500/15 text-amber-300 ring-amber-500/30"
            }
          >
            <CalendarClock size={10} />
            {daysToClose < 0 ? "closed" : daysToClose === 0 ? "closes today" : `${daysToClose}d left`}
          </Chip>
        )}
      </div>

      {/* Hover actions: move without dragging, and open the posting itself. */}
      <div className="absolute right-1.5 top-8 flex items-center gap-1 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
        {job.applyUrl && (
          <a
            href={job.applyUrl}
            target="_blank"
            rel="noopener noreferrer"
            draggable={false}
            title="Open the posting"
            aria-label={"Open the posting for " + job.title}
            className="grid h-6 w-6 place-items-center rounded border border-line bg-surface-2 text-fg-subtle transition hover:text-accent-soft"
          >
            <ExternalLink size={11} aria-hidden />
          </a>
        )}
        <button
          ref={menuBtnRef}
          onClick={() => setMenu((m) => !m)}
          title="Move to another status"
          aria-label={"Move " + job.title + " to another status"}
          aria-haspopup="menu"
          aria-expanded={menu}
          className="grid h-6 w-6 place-items-center rounded border border-line bg-surface-2 text-fg-subtle transition hover:text-accent-soft"
        >
          <MoveRight size={11} aria-hidden />
        </button>
      </div>

      {/* In a portal: the column scrolls its own cards and the board scrolls
          sideways, so a menu drawn inside the card was clipped by both. */}
      <PopoverMenu
        anchorRef={menuBtnRef}
        open={menu}
        onClose={() => setMenu(false)}
        align="right"
        width={190}
      >
        <p className="px-2.5 py-1 text-2xs uppercase tracking-wide text-fg-faint">Move to</p>
        {STATUS_ORDER.map((s) => {
          const sm = STATUS_META[s];
          return (
            <button
              key={s}
              onClick={() => {
                setMenu(false);
                if (s !== status) onMove(s);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-2xs transition hover:bg-white/5"
            >
              <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", sm.dot)} />
              <span className="text-fg-muted">{sm.label}</span>
              {s === status && <Check size={11} className="ml-auto text-emerald-400" />}
            </button>
          );
        })}
      </PopoverMenu>
    </div>
  );
}

/* ----------------------------------------------------------------- toggle */

function Toggle({
  on,
  onClick,
  title,
  tone,
  children,
}: {
  on: boolean;
  onClick: () => void;
  title: string;
  tone: "teal" | "orange";
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium ring-1 ring-inset transition",
        on
          ? tone === "teal"
            ? "bg-teal-500/20 text-teal-100 ring-teal-400/50"
            : "bg-orange-500/20 text-orange-100 ring-orange-400/50"
          : "bg-surface-2 text-fg-subtle ring-line hover:text-fg hover:ring-line-2",
      )}
    >
      {children}
    </button>
  );
}
