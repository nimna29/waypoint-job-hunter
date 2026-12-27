"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, Archive, ArrowLeftRight, ChevronDown, Copy, Loader2, MoreHorizontal, Pin, PinOff, Trash2, Undo2, X,
} from "lucide-react";
import type { JobTrack, Status } from "@prisma/client";
import { APPLIED_STATUSES, STATUS_META, STATUS_ORDER } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { copyText, jobAsText } from "./copy-job-button";
import { Button, IconButton, StatusChip, buttonClass } from "./ui";
import { Modal } from "./modal";
import { useNavigation } from "./navigation-progress";
import { PopoverMenu } from "./popover-menu";

/**
 * Ticking jobs on the board and changing them together (2026-12-26): status, archive,
 * pin, side, copy or delete. Everything but delete leaves an Undo behind it.
 *
 * The rows are server-rendered, so what is ticked lives in a small store that each
 * box subscribes to by its own id: ticking one row of eight hundred re-renders one
 * box and the bar, not the table.
 */
export type SelectableJob = { id: string; title: string; company: string; status: Status; pinned: boolean };

/** `undo` is the request that takes it back. */
export type Notice = { text: string; undo?: object };

function createStore() {
  let ids: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  return {
    /** The last box pressed, where a shift-click starts from. */
    anchor: null as string | null,
    get: () => ids,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    replace(next: ReadonlySet<string>) {
      ids = next;
      listeners.forEach((l) => l());
    },
    set(changed: string[], on: boolean) {
      const next = new Set(ids);
      for (const id of changed) on ? next.add(id) : next.delete(id);
      this.replace(next);
    },
  };
}

type Store = ReturnType<typeof createStore>;
const Selection = createContext<{ store: Store; setNotice: (n: Notice | null) => void } | null>(null);

const NONE: ReadonlySet<string> = new Set();
const nothing = () => () => {};

/** Every call to /api/jobs/bulk, with its error as a sentence. */
export async function bulkJobs<T = { count: number; batch: string; ids: string[] }>(body: object): Promise<T> {
  const res = await fetch("/api/jobs/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "That did not work. Nothing was changed.");
  return j;
}

export const countJobs = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "job" : "jobs"}`;

/** Refreshes the board and leaves "Archived 12 jobs. Undo" at the foot of it. */
export function useBulkDone() {
  const router = useRouter();
  const { run } = useNavigation();
  const selection = useContext(Selection);
  return useCallback(
    (notice: Notice) => {
      selection?.setNotice(notice);
      run("bulk", () => router.refresh());
    },
    [router, run, selection],
  );
}

/** Wraps a board. `jobs` is what is in view: a job a filter hides is unticked, so
 *  nothing off the screen can be changed by accident. */
export function JobSelection({
  jobs,
  track,
  className,
  children,
}: {
  jobs: SelectableJob[];
  track: JobTrack;
  className?: string;
  children: React.ReactNode;
}) {
  const [store] = useState(createStore);
  const [notice, setNotice] = useState<Notice | null>(null);
  const value = useMemo(() => ({ store, setNotice }), [store]);

  useEffect(() => {
    const inView = new Set(jobs.map((j) => j.id));
    const left = [...store.get()].filter((id) => inView.has(id));
    if (left.length !== store.get().size) store.replace(new Set(left));
  }, [jobs, store]);

  return (
    <Selection.Provider value={value}>
      <div className={className}>
        {children}
        <SelectionBar jobs={jobs} track={track} store={store} notice={notice} setNotice={setNotice} />
      </div>
    </Selection.Provider>
  );
}

const BOX = "h-4 w-4 shrink-0 cursor-pointer accent-[var(--color-accent)]";
/* The whole cell is the target: a near miss would otherwise open the job. */
const CELL = "flex h-full min-h-9 cursor-pointer select-none items-center justify-center";

/** One row's box. Shift-click ticks everything between it and the last one pressed. */
export function SelectJob({ id, title }: { id: string; title: string }) {
  const store = useContext(Selection)?.store;
  const on = useSyncExternalStore(store?.subscribe ?? nothing, () => store?.get().has(id) ?? false, () => false);
  if (!store) return null;

  function toggle(e: React.ChangeEvent<HTMLInputElement>) {
    let ids = [id];
    if ((e.nativeEvent as MouseEvent).shiftKey && store!.anchor) {
      const all = [...document.querySelectorAll<HTMLInputElement>("input[data-select-job]")].map((b) => b.dataset.selectJob!);
      const [from, to] = [all.indexOf(store!.anchor), all.indexOf(id)].sort((a, b) => a - b);
      if (from >= 0) ids = all.slice(from, to + 1);
    }
    store!.anchor = id;
    store!.set(ids, e.target.checked);
  }
  return (
    <label className={CELL}>
      <input type="checkbox" data-select-job={id} checked={on} onChange={toggle} aria-label={`Select ${title}`} className={BOX} />
    </label>
  );
}

/** The box in a table's heading: every row of that one table. */
export function SelectAllJobs({ ids, label }: { ids: string[]; label: string }) {
  const store = useContext(Selection)?.store;
  const ref = useRef<HTMLInputElement>(null);
  const chosen = useSyncExternalStore(
    store?.subscribe ?? nothing,
    () => (store ? ids.reduce((n, id) => n + (store.get().has(id) ? 1 : 0), 0) : 0),
    () => 0,
  );
  const all = chosen === ids.length;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = chosen > 0 && !all;
  }, [chosen, all]);
  if (!store) return null;
  return (
    <label className={CELL} title={all ? "Untick this table" : "Tick this whole table"}>
      <input
        ref={ref}
        type="checkbox"
        checked={all}
        onChange={(e) => store.set(ids, e.target.checked)}
        aria-label={`Select every job in ${label}`}
        className={BOX}
      />
    </label>
  );
}

/** A button in the bar that opens a menu above it. */
function BarMenu({
  label,
  disabled,
  children,
}: {
  label: React.ReactNode;
  disabled: boolean;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        ref={ref}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={buttonClass()}
      >
        {label}
      </button>
      <PopoverMenu anchorRef={ref} open={open} onClose={close} width={210}>
        {children(close)}
      </PopoverMenu>
    </>
  );
}

const ITEM = "flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-fg-muted transition hover:bg-white/5 hover:text-fg";

type Losses = { files: number; letters: number; prep: number; notes: number };

function SelectionBar({
  jobs,
  track,
  store,
  notice,
  setNotice,
}: {
  jobs: SelectableJob[];
  track: JobTrack;
  store: Store;
  notice: Notice | null;
  setNotice: (n: Notice | null) => void;
}) {
  const ids = useSyncExternalStore(store.subscribe, store.get, () => NONE);
  const done = useBulkDone();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"archive" | "delete" | null>(null);
  const [losses, setLosses] = useState<Losses | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = jobs.filter((j) => ids.has(j.id));
  const picked = chosen.map((j) => j.id);
  // A view shows archived jobs or live ones, never both.
  const restoring = chosen.length > 0 && chosen.every((j) => j.status === "ARCHIVED");
  const sent = chosen.filter((j) => APPLIED_STATUSES.includes(j.status)).length;
  const otherSide = track === "IT" ? "OTHER" : "IT";

  async function act(work: () => Promise<Notice>) {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      setAsking(null);
      store.replace(NONE);
      done(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  const setStatus = (status: Status) =>
    act(async () => {
      const r = await bulkJobs({ action: "status", ids: picked, status });
      const text = status === "ARCHIVED" ? `Archived ${countJobs(r.count)}.` : `Moved ${countJobs(r.count)} to ${STATUS_META[status].label}.`;
      return { text, undo: r.count ? { action: "restore", batch: r.batch } : undefined };
    });
  const restore = (body: object) => act(async () => ({ text: `Put back ${countJobs((await bulkJobs({ action: "restore", ...body })).count)}.` }));
  const pin = (pinned: boolean) =>
    act(async () => {
      const r = await bulkJobs({ action: "pin", ids: picked, pinned });
      return { text: `${pinned ? "Pinned" : "Unpinned"} ${countJobs(r.count)}.`, undo: { action: "pin", ids: r.ids, pinned: !pinned } };
    });
  const changeSide = () =>
    act(async () => {
      const r = await bulkJobs({ action: "track", ids: picked, track: otherSide });
      return {
        text: `Moved ${countJobs(r.count)} to ${otherSide === "IT" ? "IT" : "Other jobs"}.`,
        undo: { action: "track", ids: r.ids, track },
      };
    });
  const undo = (body: object) =>
    act(async () => {
      const r = await bulkJobs(body);
      return { text: `Undone for ${countJobs(r.count)}.` };
    });
  const remove = () => act(async () => ({ text: `Deleted ${countJobs((await bulkJobs({ action: "delete", ids: picked })).count)}.` }));

  /** Archiving an application asks first: the Applied total would quietly fall. */
  const archive = () => (sent ? ask("archive") : setStatus("ARCHIVED"));
  function ask(what: "archive" | "delete") {
    setError(null);
    setLosses(null);
    setAsking(what);
    if (what === "delete") bulkJobs<Losses>({ action: "weigh", ids: picked }).then(setLosses, () => {});
  }
  async function copy() {
    await copyText(chosen.map(jobAsText).join("\n\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const spin = <Loader2 size={13} className="animate-spin" aria-hidden />;
  const plural = (n: number, one: string, many = `${one}s`) => n > 0 && `${n} ${n === 1 ? one : many}`;
  const going =
    losses &&
    [
      plural(losses.files, "file"),
      plural(losses.letters, "written document"),
      plural(losses.prep, "interview prep deck"),
      losses.notes > 0 && `your notes on ${countJobs(losses.notes)}`,
    ].filter(Boolean);
  const sentText =
    sent === chosen.length
      ? sent === 1 ? "This is an application you have sent." : "These are applications you have sent."
      : `${sent} of these ${sent === 1 ? "is an application" : "are applications"} you have sent.`;

  const show = chosen.length > 0 || notice;
  return (
    <>
      {/* The live region stays mounted, or a screen reader misses the first message. */}
      <div role="status" className={show ? "sticky bottom-4 z-30 flex justify-center" : "sr-only"}>
        {show && (
          <div className="animate-fade-in flex max-w-full flex-wrap items-center gap-2 rounded-panel border border-line-2 bg-surface-3 py-2 pl-4 pr-2 text-xs text-fg-muted shadow-2xl">
            {chosen.length > 0 ? (
              <>
                <span className="mr-1 font-medium tabular-nums text-fg">
                  {countJobs(chosen.length)} {copied ? "copied" : "selected"}
                </span>
                {chosen.length < jobs.length && (
                  <Button variant="ghost" onClick={() => store.set(jobs.map((j) => j.id), true)} disabled={busy}>
                    Select all {jobs.length} in view
                  </Button>
                )}
                {restoring ? (
                  <Button variant="primary" onClick={() => restore({ ids: picked })} disabled={busy}>
                    {busy ? spin : <Undo2 size={13} aria-hidden />} Put back on the board
                  </Button>
                ) : (
                  <Button variant="primary" onClick={archive} disabled={busy}>
                    {busy ? spin : <Archive size={13} aria-hidden />} Archive
                  </Button>
                )}
                <BarMenu disabled={busy} label={<>Set status <ChevronDown size={13} aria-hidden /></>}>
                  {(close) =>
                    STATUS_ORDER.filter((s) => s !== "ARCHIVED" && chosen.some((j) => j.status !== s)).map((s) => (
                      <button key={s} type="button" role="menuitem" className={ITEM} onClick={() => { close(); setStatus(s); }}>
                        <StatusChip status={s} />
                      </button>
                    ))
                  }
                </BarMenu>
                <BarMenu disabled={busy} label={<><MoreHorizontal size={14} aria-hidden /> More</>}>
                  {(close) => {
                    const item = (icon: React.ReactNode, text: string, go: () => void, danger = false) => (
                      <button
                        type="button"
                        role="menuitem"
                        className={cn(ITEM, danger && "border-t border-line text-red-300 hover:bg-red-500/10 hover:text-red-200")}
                        onClick={() => { close(); go(); }}
                      >
                        {icon} {text}
                      </button>
                    );
                    return (
                      <>
                        {chosen.some((j) => !j.pinned) && item(<Pin size={13} aria-hidden />, "Pin to the top", () => pin(true))}
                        {chosen.some((j) => j.pinned) && item(<PinOff size={13} aria-hidden />, "Unpin", () => pin(false))}
                        {track !== "ABROAD" &&
                          item(<ArrowLeftRight size={13} aria-hidden />, otherSide === "IT" ? "Move to IT" : "Move to Other jobs", changeSide)}
                        {item(<Copy size={13} aria-hidden />, "Copy titles and companies", copy)}
                        {item(<Trash2 size={13} aria-hidden />, "Delete permanently", () => ask("delete"), true)}
                      </>
                    );
                  }}
                </BarMenu>
                <IconButton label="Clear the selection" onClick={() => store.replace(NONE)} disabled={busy}>
                  <X size={14} />
                </IconButton>
              </>
            ) : (
              notice && (
                <>
                  <span className="mr-1 text-fg">{notice.text}</span>
                  {notice.undo && (
                    <Button onClick={() => undo(notice.undo!)} disabled={busy}>
                      {busy ? spin : <Undo2 size={13} aria-hidden />} Undo
                    </Button>
                  )}
                  <IconButton label="Dismiss" onClick={() => setNotice(null)} disabled={busy}>
                    <X size={14} />
                  </IconButton>
                </>
              )
            )}
            {error && !asking && <span className="basis-full pb-0.5 text-red-300">{error}</span>}
          </div>
        )}
      </div>

      <Modal
        open={asking !== null}
        onClose={() => setAsking(null)}
        busy={busy}
        role="alertdialog"
        title={`${asking === "delete" ? "Delete" : "Archive"} ${countJobs(chosen.length)}?`}
        icon={<AlertTriangle size={16} className={asking === "delete" ? "text-red-400" : "text-amber-400"} aria-hidden />}
        footer={
          <>
            {/* Opens on the safe answer, like the single delete. */}
            <Button size="lg" onClick={() => setAsking(null)} disabled={busy} data-autofocus>
              Cancel
            </Button>
            {!restoring && (
              <Button variant={asking === "delete" ? "secondary" : "primary"} size="lg" onClick={() => setStatus("ARCHIVED")} disabled={busy}>
                {busy && asking === "archive" ? spin : <Archive size={13} aria-hidden />} Archive
              </Button>
            )}
            {asking === "delete" && (
              <Button variant="danger" size="lg" onClick={remove} disabled={busy}>
                {busy ? spin : <Trash2 size={13} aria-hidden />} Delete permanently
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-3 px-5 py-4 text-xs leading-relaxed text-fg-muted">
          {sent > 0 && <p className="text-amber-300">{sentText}</p>}
          {asking === "delete" ? (
            <>
              <p>
                This cannot be undone.
                {going && going.length > 0 && (
                  <> It also deletes <span className="font-medium text-fg">{going.join(", ")}</span>.</>
                )}
              </p>
              <p className="text-fg-subtle">A later search can add a deleted job again. An archived one stays away.</p>
            </>
          ) : (
            <p>An archived job leaves your Applied total and the pipeline until you put it back.</p>
          )}
          {error && <p role="alert" className="text-red-300">{error}</p>}
        </div>
      </Modal>
    </>
  );
}
