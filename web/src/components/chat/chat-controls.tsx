"use client";

import { useEffect, useRef, useState } from "react";
import {
  Briefcase, Check, ChevronDown, Cloud, HardDrive, Loader2, Plus, RefreshCw, Search, Settings2, SquareTerminal, X,
} from "lucide-react";
import { PopoverMenu } from "@/components/popover-menu";
import { ProgressLink } from "@/components/navigation-progress";
import { Button } from "@/components/ui";
import {
  CONTEXT_BLOCKS, formatTokens, type ContextBlockId, type PublicProvider,
} from "@/lib/llm/catalog";
import type { ContextReport } from "@/lib/llm/threads";
import { cn } from "@/lib/utils";

/* -------------------------------------------------------------- model pick */

/**
 * Which connection and which model this chat talks to. The model list is
 * fetched from the provider when the picker opens, which is also a quiet
 * connection test - a dead local server shows up here, not after a send.
 */
export function ModelPicker({
  providers,
  providerId,
  model,
  onChange,
  disabled,
}: {
  providers: PublicProvider[];
  providerId: string | null;
  model: string;
  onChange: (providerId: string, model: string) => void;
  disabled?: boolean;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [pid, setPid] = useState(providerId);
  const [m, setM] = useState(model);
  const [models, setModels] = useState<{ id: string; label?: string }[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const current = providers.find((p) => p.id === providerId) ?? null;
  const enabled = providers.filter((p) => p.enabled);

  async function load(id: string | null) {
    if (!id) return;
    setLoading(true);
    setNote(null);
    try {
      const res = await fetch("/api/llm/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerId: id }),
      });
      const j = await res.json();
      setModels(j.models ?? []);
      if (!j.ok) setNote(j.note);
    } catch {
      setNote("Could not reach the app server.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    setPid(providerId);
    setM(model);
    void load(providerId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (providers.length === 0) {
    return (
      <ProgressLink
        href="/settings/ai"
        className="inline-flex h-7 items-center gap-1.5 rounded-control border border-dashed border-amber-500/50 px-2.5 text-2xs text-amber-200 transition hover:bg-amber-500/10"
      >
        <Settings2 size={12} aria-hidden /> Connect a model first
      </ProgressLink>
    );
  }

  return (
    <>
      <button
        ref={anchor}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        title={current ? `${current.name} · ${current.baseUrl}` : "Choose a model"}
        className="inline-flex h-7 max-w-[22rem] items-center gap-1.5 rounded-control border border-line bg-surface-2 px-2.5 text-2xs text-fg-muted transition hover:border-line-2 hover:text-fg disabled:opacity-50"
      >
        {current?.kind === "AGENT_CLI" ? (
          <SquareTerminal size={12} className="shrink-0 text-violet-300" aria-hidden />
        ) : current?.local ? (
          <HardDrive size={12} className="shrink-0 text-emerald-400" aria-hidden />
        ) : (
          <Cloud size={12} className="shrink-0 text-sky-400" aria-hidden />
        )}
        <span className="truncate">
          {current ? (
            <>
              <span className="text-fg-subtle">{current.name}</span>
              <span className="mx-1 text-fg-faint">/</span>
              {model || (current.kind === "AGENT_CLI" ? "default" : <span className="text-amber-300">no model</span>)}
            </>
          ) : (
            <span className="text-amber-300">Choose a model</span>
          )}
        </span>
        <ChevronDown size={12} className="shrink-0 text-fg-faint" aria-hidden />
      </button>

      <PopoverMenu anchorRef={anchor} open={open} onClose={() => setOpen(false)} width={340}>
        <div className="space-y-3 p-3">
          <label className="block">
            <span className="text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle">Connection</span>
            <select
              value={pid ?? ""}
              onChange={(e) => {
                const next = enabled.find((p) => p.id === e.target.value);
                setPid(e.target.value);
                setM(next?.model ?? "");
                setModels(null);
                void load(e.target.value);
              }}
              className="mt-1 h-8 w-full rounded-control border border-line bg-surface-2 px-2 text-sm text-fg"
            >
              {enabled.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.local ? " (this PC)" : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="flex items-center justify-between text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle">
              Model
              <button
                type="button"
                onClick={() => load(pid)}
                className="inline-flex items-center gap-1 normal-case tracking-normal text-fg-faint hover:text-fg-muted"
              >
                {loading ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />} list
              </button>
            </span>
            <input
              list="chat-model-list"
              value={m}
              onChange={(e) => setM(e.target.value)}
              placeholder="model name"
              className="mt-1 h-8 w-full rounded-control border border-line bg-surface-2 px-2 text-sm text-fg placeholder:text-fg-faint"
            />
            <datalist id="chat-model-list">
              {(models ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label ?? x.id}
                </option>
              ))}
            </datalist>
          </label>

          {models && models.length > 0 && (
            <ul className="max-h-48 overflow-y-auto rounded-control border border-line">
              {models.map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    onClick={() => setM(x.id)}
                    className={cn(
                      "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs transition hover:bg-white/5",
                      x.id === m ? "text-fg" : "text-fg-subtle",
                    )}
                  >
                    <Check size={12} className={x.id === m ? "text-accent" : "invisible"} aria-hidden />
                    <span className="truncate">{x.label ?? x.id}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {note && <p className="text-2xs leading-snug text-amber-300">{note}</p>}

          <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
            <ProgressLink href="/settings/ai" className="text-2xs text-fg-faint hover:text-fg-muted">
              Manage connections
            </ProgressLink>
            <Button
              variant="primary"
              size="sm"
              disabled={!pid || (!m.trim() && enabled.find((p) => p.id === pid)?.kind !== "AGENT_CLI")}
              onClick={() => {
                onChange(pid!, m.trim());
                setOpen(false);
              }}
            >
              Use this model
            </Button>
          </div>
        </div>
      </PopoverMenu>
    </>
  );
}

/* --------------------------------------------------------- context chips */

/**
 * The context switches, each with its size. The total is set against the
 * model's window, because on a local model the CV alone can fill it.
 */
export function ContextChips({
  context,
  report,
  hasJob,
  window,
  onToggle,
  disabled,
  lead,
}: {
  context: string[];
  report: ContextReport | null;
  hasJob: boolean;
  window: number | null;
  onToggle: (id: ContextBlockId) => void;
  disabled?: boolean;
  /** Shown first in the row - the job picker. */
  lead?: React.ReactNode;
}) {
  const blocks = CONTEXT_BLOCKS.filter((b) => hasJob || !b.jobOnly);
  const total = report?.tokens ?? null;
  const share = total != null && window ? total / window : null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-0.5 text-2xs font-medium uppercase tracking-[0.06em] text-fg-faint">Context</span>
      {lead}
      {blocks.map((b) => {
        const on = context.includes(b.id);
        const r = report?.blocks.find((x) => x.id === b.id);
        return (
          <button
            key={b.id}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onToggle(b.id)}
            title={r?.missing ? `Not found: ${r.missing}` : r?.builtIn ? `${b.blurb} You have no file of your own, so the app's built-in version is used.` : b.blurb}
            className={cn(
              "inline-flex h-6 items-center gap-1 rounded-chip px-2 text-2xs ring-1 ring-inset transition disabled:opacity-50",
              on
                ? r?.missing
                  ? "bg-amber-500/10 text-amber-200 ring-amber-500/40"
                  : "bg-accent/12 text-accent-soft ring-accent/40"
                : "text-fg-faint ring-line hover:text-fg-subtle hover:ring-line-2",
            )}
          >
            {on && <Check size={10} aria-hidden />}
            {b.label}
            {on && r?.builtIn && <span className="opacity-70">built-in</span>}
            {on && r && !r.missing && <span className="tabular-nums opacity-70">{formatTokens(r.tokens)}</span>}
            {on && r?.missing && <span className="opacity-80">missing</span>}
          </button>
        );
      })}
      {total != null && (
        <span
          className={cn(
            "ml-auto text-2xs tabular-nums",
            share != null && share > 0.75 ? "text-amber-300" : "text-fg-faint",
          )}
          title="Rough count, at four characters a token. This goes out with every message."
        >
          about {formatTokens(total)} tokens
          {window ? ` of ${formatTokens(window)}` : ""}
        </span>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- job picker */

type JobHit = {
  id: string;
  title: string;
  company: string;
  location: string | null;
  fitScore: number | null;
  status: string;
  track: string;
};

const pretty = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

/**
 * One job from the board, attached to the chat.
 *
 * Their words, 2026-11-09: "give option to search and select a job from the
 * board, No need to select the entire board everytime." The board block is a
 * one-line summary of dozens of jobs; this puts ONE job in full - the advert,
 * the fit assessment, the notes - and opens the job prompts (score it, the
 * gaps, a letter). Searching is the existing /api/jobs?q= that the Network tab
 * uses to link a job to a person: title or company, archived jobs left out.
 */
export function JobPicker({
  jobId,
  jobLabel,
  onPick,
  disabled,
}: {
  jobId: string | null;
  jobLabel: string | null;
  onPick: (job: { id: string; label: string } | null) => void;
  disabled?: boolean;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<JobHit[] | null>(null);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const t = setTimeout(
      () => {
        fetch(`/api/jobs?q=${encodeURIComponent(q.trim())}`)
          .then((r) => r.json())
          .then((j) => {
            if (stale) return;
            setHits(j.jobs ?? []);
            setActive(0);
          })
          .catch(() => !stale && setHits([]));
      },
      q.trim() ? 200 : 0,
    );
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [open, q]);

  // Keep the highlighted row in view while arrowing through the list.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function choose(h: JobHit) {
    onPick({ id: h.id, label: h.company ? `${h.title} - ${h.company}` : h.title });
    setOpen(false);
    setQ("");
  }

  return (
    <>
      <span className="inline-flex items-center">
        <button
          ref={anchor}
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          title={jobId ? "Attach a different job" : "Search the board and attach one job to this chat"}
          className={cn(
            "inline-flex h-6 max-w-[18rem] items-center gap-1 px-2 text-2xs ring-1 ring-inset transition disabled:opacity-50",
            jobId
              ? "rounded-l-chip bg-accent/12 text-accent-soft ring-accent/40"
              : "rounded-chip text-fg-subtle ring-line hover:text-fg hover:ring-line-2",
          )}
        >
          {jobId ? <Briefcase size={10} aria-hidden className="shrink-0" /> : <Plus size={10} aria-hidden />}
          <span className="truncate">{jobId ? (jobLabel ?? "A job") : "Job from the board"}</span>
          <ChevronDown size={10} aria-hidden className="shrink-0 opacity-70" />
        </button>
        {jobId && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPick(null)}
            aria-label="Detach the job from this chat"
            title="Detach the job"
            className="inline-flex h-6 items-center rounded-r-chip bg-accent/12 px-1.5 text-accent-soft ring-1 ring-inset ring-accent/40 transition hover:bg-accent/20 disabled:opacity-50"
          >
            <X size={10} aria-hidden />
          </button>
        )}
      </span>

      <PopoverMenu anchorRef={anchor} open={open} onClose={() => setOpen(false)} width={380}>
        <div className="border-b border-line p-2">
          <label className="flex items-center gap-2 rounded-control border border-line bg-surface px-2 focus-within:border-line-2">
            <Search size={13} className="shrink-0 text-fg-faint" aria-hidden />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                const n = hits?.length ?? 0;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(n - 1, a + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(0, a - 1));
                } else if (e.key === "Enter" && hits?.[active]) {
                  e.preventDefault();
                  choose(hits[active]);
                }
              }}
              placeholder="Search by title or company..."
              aria-label="Search the board"
              className="h-8 min-w-0 flex-1 bg-transparent text-xs text-fg outline-none placeholder:text-fg-faint"
            />
          </label>
        </div>
        {/* A fixed height, so the menu does not jump as results arrive. */}
        <div ref={list} role="listbox" aria-label="Jobs" className="h-64 overflow-y-auto py-1">
          {hits === null ? (
            <div className="grid h-full place-items-center text-fg-faint">
              <Loader2 size={14} className="animate-spin" aria-label="Loading" />
            </div>
          ) : hits.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-fg-faint">No job on the board matches that.</p>
          ) : (
            hits.map((h, i) => (
              <button
                key={h.id}
                type="button"
                role="option"
                data-i={i}
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(h)}
                className={cn(
                  "flex w-full items-start gap-2 px-3 py-1.5 text-left transition",
                  i === active && "bg-white/[0.06]",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-xs", h.id === jobId ? "text-accent-soft" : "text-fg")}>
                    {h.title}
                  </span>
                  <span className="block truncate text-2xs text-fg-subtle">
                    {h.company}
                    {h.location ? ` · ${h.location}` : ""}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5 text-2xs text-fg-faint">
                  {h.fitScore != null && <span className="tabular-nums text-fg-subtle">{h.fitScore.toFixed(1)}</span>}
                  <span>
                    {h.track !== "IT" ? `${pretty(h.track)} · ` : ""}
                    {pretty(h.status)}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      </PopoverMenu>
    </>
  );
}
