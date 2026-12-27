"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Search, SlidersHorizontal, X, GraduationCap, FileWarning, ClipboardList, ChevronDown,
} from "lucide-react";
import {
  FRESHNESS_OPTIONS,
  STATUS_ORDER,
  STATUS_META,
  CATEGORY_META,
  WORK_MODE_META,
  LEVEL_META,
} from "@/lib/constants";
import type { JobTrack } from "@prisma/client";
import { TRACK_CATEGORIES } from "@/lib/track";
import { Button, buttonClass } from "./ui";
import { useNavigation } from "./navigation-progress";
import { cn } from "@/lib/utils";

/*
 * The filters live in the URL, so every link back to the board - the header
 * Dashboard link, "Back to dashboard" on a job page, a bookmark, reopening the
 * app - used to land on a bare "/" and throw the filter set away. The last one
 * is remembered here and put back when the board is opened with no parameters
 * of its own. localStorage rather than sessionStorage, so a second browser tab
 * opens on the same view.
 *
 * Reset stores an empty string, which is how a deliberate "show me everything
 * again" survives instead of being undone on the next visit.
 */
const FILTER_KEY = "job-hunter:board-filters";
/** Each board remembers its own filters: "/" keeps the original key, so nothing
 *  stored before Jobs Abroad existed is lost; /abroad gets a key of its own. */
const filterKeyFor = (pathname: string) => (pathname === "/" ? FILTER_KEY : `${FILTER_KEY}:${pathname}`);
const PANEL_KEY = "job-hunter:board-filters-open";

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // private mode, or storage blocked - the board still works.
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------ small parts */

const selectCls =
  "h-8 w-full rounded-control border border-line bg-surface-2 px-2 text-xs text-fg-muted outline-none transition hover:border-line-2 focus:border-accent/70";

/** A labelled control in the advanced panel. Every filter says what it is. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle">
        {label}
      </span>
      {children}
    </label>
  );
}

/** One of the three one-click filters that sit on the top row. */
function Toggle({
  on,
  onClick,
  tone,
  title,
  children,
}: {
  on: boolean;
  onClick: () => void;
  tone: "teal" | "amber" | "orange";
  title: string;
  children: React.ReactNode;
}) {
  const active =
    tone === "teal"
      ? "bg-teal-500/20 text-teal-100 ring-teal-400/50"
      : tone === "amber"
        ? "bg-amber-500/20 text-amber-100 ring-amber-400/50"
        : "bg-orange-500/20 text-orange-100 ring-orange-400/50";
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium ring-1 ring-inset transition",
        on ? active : "bg-surface-2 text-fg-subtle ring-line hover:text-fg hover:ring-line-2",
      )}
    >
      {children}
    </button>
  );
}

/** One applied filter, with the × that removes just that one. */
function ActiveChip({ label, value, onClear }: { label: string; value: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-chip bg-accent/10 py-1 pl-2 pr-1 text-2xs text-accent-soft ring-1 ring-inset ring-accent/30">
      <span className="text-accent-soft/70">{label}</span>
      <span className="font-medium">{value}</span>
      <button
        type="button"
        onClick={onClear}
        aria-label={`Remove filter: ${label} ${value}`}
        className="grid h-4 w-4 place-items-center rounded transition hover:bg-accent/25 hover:text-white"
      >
        <X size={11} />
      </button>
    </span>
  );
}

/* -------------------------------------------------------------------- bar */

export function FilterBar({
  hiddenByFreshness,
  hiddenByStatus = 0,
  track = "IT",
}: {
  hiddenByFreshness: number;
  /** Jobs in a status other than New, hidden by the default view. */
  hiddenByStatus?: number;
  /** The side of the search on view. Decides which categories are offered. */
  track?: JobTrack;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  /* One shared transition for the whole app, so the bar at the top of the
     window reports this the same way it reports a row click or a refresh. */
  const { run, pending } = useNavigation();
  const panelId = useId();

  const search = params.toString();

  /* ------------------------------------------------ remembering the filters */

  /*
   * Restore on the first render only, then record. Without the ref a bare visit
   * would save "" over the stored filters before it ever got the chance to read
   * them back.
   */
  const settled = useRef(false);
  useEffect(() => {
    if (!settled.current) {
      settled.current = true;
      if (!search) {
        const saved = readStored(filterKeyFor(pathname));
        if (saved) {
          router.replace(`${pathname}?${saved}`, { scroll: false });
          return; // the restored URL comes back through this effect and is saved then.
        }
      }
    }
    writeStored(filterKeyFor(pathname), search);
  }, [search, pathname, router]);

  /* ---------------------------------------------------------- current state */

  const days = params.get("days") ?? "14";
  const q = params.get("q") ?? "";
  // The board opens on New. "all" is an explicit choice and stays in the URL;
  // only the absence of the parameter means the default.
  const status = params.get("status") ?? "NEW";
  const mode = params.get("mode") ?? "all";
  const category = params.get("category") ?? "all";
  const minFit = params.get("minFit") ?? "0";
  const level = params.get("level") ?? "all";
  const needs = params.get("needs") ?? "";
  const assignment = params.get("assignment") ?? "";
  // "Applied in" view from the dashboard tile: 1, 3 or 7 calendar days.
  const appliedIn = params.get("applied") ?? "";
  const sort = params.get("sort") ?? "fit";

  /* ------------------------------------------------------------- navigation */

  const push = useCallback(
    (next: URLSearchParams) => {
      const qs = next.toString();
      run("filters", () => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    },
    [pathname, router, run],
  );

  const set = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(params.toString());
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      push(next);
    },
    [params, push],
  );

  const setStatus = useCallback(
    (value: string) => {
      const next = new URLSearchParams(params.toString());
      if (value === "NEW") next.delete("status");
      else next.set("status", value);
      push(next);
    },
    [params, push],
  );

  /*
   * Turning the assignment view on clears the status and freshness filters with
   * it. An assignment only ever sits on a job applied for weeks ago, so leaving
   * either one in place would show an empty table and look like a bug.
   */
  const toggleAssignments = useCallback(() => {
    const next = new URLSearchParams(params.toString());
    if (params.get("assignment") === "1") {
      next.delete("assignment");
    } else {
      next.set("assignment", "1");
      next.delete("status");
      next.delete("days");
      next.delete("needs");
    }
    push(next);
  }, [params, push]);

  /* ------------------------------------------------------------- the search */

  /*
   * Typing used to fire a server round trip per keystroke - eight requests to
   * search for "engineer", each re-querying Postgres and repainting the board.
   * The box is local now and the URL catches up 300ms after the last key.
   */
  const [draft, setDraft] = useState(q);
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setDraft(q);
  }, [q]);
  useEffect(() => {
    if (draft === q) return;
    const t = setTimeout(() => {
      typing.current = false;
      set("q", draft);
    }, 300);
    return () => clearTimeout(t);
  }, [draft, q, set]);

  /* ----------------------------------------------------- what is applied now */

  const applied = useMemo(() => {
    const out: { key: string; label: string; value: string; clear: () => void }[] = [];
    if (q)
      out.push({ key: "q", label: "Search", value: `"${q}"`, clear: () => { setDraft(""); set("q", ""); } });
    if (status !== "NEW")
      out.push({
        key: "status",
        label: "Status",
        value: status === "all" ? "All statuses" : STATUS_META[status as keyof typeof STATUS_META]?.label ?? status,
        clear: () => setStatus("NEW"),
      });
    if (days !== "14")
      out.push({
        key: "days",
        label: "Posted",
        value: days === "0" ? "Any time" : `within ${FRESHNESS_OPTIONS.find((o) => String(o.days) === days)?.label ?? `${days} days`}`,
        clear: () => set("days", "14"),
      });
    if (level !== "all")
      out.push({
        key: "level",
        label: "Level",
        value: level === "entry" ? "Entry level" : LEVEL_META[level as keyof typeof LEVEL_META]?.label ?? level,
        clear: () => set("level", "all"),
      });
    if (mode !== "all")
      out.push({
        key: "mode",
        label: "Mode",
        value: WORK_MODE_META[mode as keyof typeof WORK_MODE_META]?.label ?? mode,
        clear: () => set("mode", "all"),
      });
    if (category !== "all")
      out.push({
        key: "category",
        label: "Category",
        value: CATEGORY_META[category as keyof typeof CATEGORY_META] ?? category,
        clear: () => set("category", "all"),
      });
    if (minFit !== "0")
      out.push({ key: "minFit", label: "Fit", value: `≥ ${minFit}`, clear: () => set("minFit", "0") });
    if (needs === "pdf")
      out.push({ key: "needs", label: "", value: "Needs a PDF", clear: () => set("needs", "") });
    if (assignment === "1")
      out.push({ key: "assignment", label: "", value: "Assignments", clear: toggleAssignments });
    if (appliedIn)
      out.push({
        key: "applied",
        label: "Applied",
        value: appliedIn === "1" ? "today" : `last ${appliedIn} days`,
        clear: () => set("applied", ""),
      });
    return out;
  }, [q, status, days, level, mode, category, minFit, needs, assignment, appliedIn, set, setStatus, toggleAssignments]);

  /* The count on the Filters button covers only what the panel hides - the
     three toggles above it are already visibly on or off. */
  const hiddenCount = applied.filter(
    (a) => !["needs", "assignment", "applied", "q", "level"].includes(a.key),
  ).length;

  /* --------------------------------------------------------------- the panel */

  /*
   * Derived, not stored in state on mount.
   *
   * `null` means "nobody has said either way this session", and then the panel
   * follows the filters: it opens whenever one of the six it holds is narrowing
   * the board, because a filter hiding rows must never itself be out of sight.
   * Reading that once on mount was wrong - the remembered filters are restored
   * a beat later, so the board came back with four filters on, the button
   * reading "Filters 4", and the panel shut.
   *
   * Once the user presses the button their choice wins, and is remembered.
   */
  const [openPref, setOpenPref] = useState<boolean | null>(null);
  useEffect(() => {
    if (readStored(PANEL_KEY) === "1") setOpenPref(true);
  }, []);
  const open = openPref ?? hiddenCount > 0;

  const togglePanel = () => {
    const next = !open;
    setOpenPref(next);
    writeStored(PANEL_KEY, next ? "1" : "0");
  };

  return (
    <section aria-label="Filters" className="space-y-2">
      <div
        className={cn(
          "rounded-panel border border-line bg-surface transition",
          pending && "opacity-70",
        )}
      >
        {/* ---------------- row 1: search, quick toggles, sort ---------------- */}
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
          <div className="relative min-w-[13rem] flex-1 sm:max-w-sm">
            <Search
              size={14}
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint"
            />
            <input
              value={draft}
              onChange={(e) => {
                typing.current = true;
                setDraft(e.target.value);
              }}
              type="search"
              aria-label="Search jobs by title, company or location"
              placeholder="Search title, company, location…"
              className="h-8 w-full rounded-control border border-line bg-surface-2 pl-8 pr-2 text-xs text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Toggle
              on={level === "entry"}
              onClick={() => set("level", level === "entry" ? "all" : "entry")}
              tone="teal"
              title={
                track === "OTHER"
                  ? "Roles asking little or no experience - full training given"
                  : "Internships, graduate schemes, entry level and junior roles only"
              }
            >
              <GraduationCap size={13} aria-hidden /> Entry level
            </Toggle>

            {/* The to-do list of tasks employers have set. Turning it on clears the
                status filter too, because an assignment only exists on a job that
                has been applied for and the board defaults to New. */}
            <Toggle
              on={assignment === "1"}
              onClick={toggleAssignments}
              tone="amber"
              title="Jobs with a take-home task or test still to hand in"
            >
              <ClipboardList size={13} aria-hidden /> Assignments
            </Toggle>

            <Toggle
              on={needs === "pdf"}
              onClick={() => set("needs", needs === "pdf" ? "" : "pdf")}
              tone="orange"
              title="Jobs whose link could not be read - open them, save the page as a PDF and upload it"
            >
              <FileWarning size={13} aria-hidden /> Needs a PDF
            </Toggle>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={togglePanel}
              aria-expanded={open}
              aria-controls={panelId}
              className={buttonClass(hiddenCount > 0 ? "primary" : "secondary", "md")}
            >
              <SlidersHorizontal size={13} aria-hidden />
              Filters
              {hiddenCount > 0 && (
                <span className="ml-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-black/25 px-1 text-2xs font-semibold tabular-nums">
                  {hiddenCount}
                </span>
              )}
              <ChevronDown
                size={13}
                aria-hidden
                className={cn("transition-transform", open && "rotate-180")}
              />
            </button>

            <label className="flex items-center gap-1.5">
              <span className="sr-only">Sort by</span>
              <select
                value={sort}
                onChange={(e) => set("sort", e.target.value)}
                className={cn(selectCls, "w-auto")}
              >
                <option value="fit">Sort: best fit</option>
                <option value="posted">Sort: newest posted</option>
                <option value="discovered">Sort: recently found</option>
                <option value="company">Sort: company</option>
              </select>
            </label>
          </div>
        </div>

        {/* ---------------- row 2: the precise filters, on request ---------------- */}
        {open && (
          <div
            id={panelId}
            className="grid gap-3 border-t border-line px-3 py-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
          >
            <Field label="Status">
              <select
                /* With no status chosen, the applied-in view shows every applied
                   status, so "New only" would be the wrong thing to display. */
                value={appliedIn && !params.get("status") ? "all" : status}
                onChange={(e) => setStatus(e.target.value)}
                className={cn(selectCls, status !== "NEW" && "border-accent/50 text-accent-soft")}
              >
                <option value="NEW">New only (default)</option>
                <option value="all">All statuses</option>
                {STATUS_ORDER.filter((s) => s !== "NEW").map((s) => (
                  <option key={s} value={s}>
                    {STATUS_META[s].label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Posted within">
              {/* A segmented control rather than a select: five short options that
                  are compared against each other, and one press changes it. */}
              <div
                role="radiogroup"
                aria-label="Posted within"
                className="flex h-8 overflow-hidden rounded-control border border-line"
              >
                {FRESHNESS_OPTIONS.map((o) => {
                  const on = String(o.days) === days;
                  return (
                    <button
                      key={o.days}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => set("days", String(o.days))}
                      className={cn(
                        "flex-1 whitespace-nowrap px-1.5 text-2xs transition",
                        on
                          ? "bg-accent/20 font-medium text-accent-soft"
                          : "bg-surface-2 text-fg-subtle hover:bg-surface-3 hover:text-fg",
                      )}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>
            </Field>

            <Field label="Experience level">
              <select value={level} onChange={(e) => set("level", e.target.value)} className={selectCls}>
                <option value="all">Any level</option>
                <option value="entry">Entry level (all)</option>
                {(["INTERN", "ENTRY", "GRADUATE", "JUNIOR", "MID", "SENIOR"] as const).map((l) => (
                  <option key={l} value={l}>
                    {LEVEL_META[l].label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Work mode">
              <select value={mode} onChange={(e) => set("mode", e.target.value)} className={selectCls}>
                <option value="all">Any work mode</option>
                {(["ONSITE", "HYBRID", "REMOTE"] as const).map((m) => (
                  <option key={m} value={m}>
                    {WORK_MODE_META[m].label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Category">
              <select
                value={category}
                onChange={(e) => set("category", e.target.value)}
                className={selectCls}
              >
                <option value="all">All categories</option>
                {/* Only the categories that exist on this side of the search. */}
                {TRACK_CATEGORIES[track].map((k) => (
                  <option key={k} value={k}>
                    {CATEGORY_META[k]}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Minimum fit">
              <select
                value={minFit}
                onChange={(e) => set("minFit", e.target.value)}
                className={selectCls}
              >
                <option value="0">Any fit</option>
                <option value="6">Fit 6.0 and above</option>
                <option value="7">Fit 7.0 and above</option>
                <option value="7.5">Fit 7.5 and above</option>
                <option value="8">Fit 8.0 and above</option>
                <option value="8.5">Fit 8.5 and above</option>
              </select>
            </Field>
          </div>
        )}
      </div>

      {/* ---------------- what is actually applied ---------------- */}
      {applied.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          <span className="text-2xs uppercase tracking-[0.06em] text-fg-faint">Filtered by</span>
          {applied.map((a) => (
            <ActiveChip key={a.key} label={a.label} value={a.value} onClear={a.clear} />
          ))}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft("");
              writeStored(FILTER_KEY, "");
              run("filters", () => router.replace(pathname, { scroll: false }));
            }}
          >
            <X size={12} aria-hidden /> Clear all
          </Button>
        </div>
      )}

      {/* ---------------- what the defaults are hiding ---------------- */}
      {status === "NEW" && !appliedIn && hiddenByStatus > 0 && (
        <p className="px-1 text-xs text-fg-faint">
          Showing <span className="text-accent-soft">New</span> only. {hiddenByStatus}{" "}
          {hiddenByStatus === 1 ? "job is" : "jobs are"} in another status.{" "}
          <button
            type="button"
            onClick={() => setStatus("all")}
            className="text-accent underline underline-offset-2 hover:text-accent-soft"
          >
            Show every status
          </button>
        </p>
      )}

      {hiddenByFreshness > 0 && (
        <p className="px-1 text-xs text-fg-faint">
          {hiddenByFreshness} older {hiddenByFreshness === 1 ? "job is" : "jobs are"} hidden by the{" "}
          {days === "0" ? "current" : `${days}-day`} freshness filter.{" "}
          <button
            type="button"
            onClick={() => set("days", "0")}
            className="text-accent underline underline-offset-2 hover:text-accent-soft"
          >
            Show all
          </button>
        </p>
      )}
    </section>
  );
}
