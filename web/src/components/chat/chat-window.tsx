"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive, ArchiveRestore, Bot, Briefcase, Cloud, HardDrive, Loader2, MoreHorizontal, Pencil, Pin, PinOff,
  Send, Sparkles, Square, SquareTerminal, Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { ProgressLink, useNavigation } from "@/components/navigation-progress";
import { PopoverMenu } from "@/components/popover-menu";
import { IconButton } from "@/components/ui";
import { CHATS_CHANGED } from "@/lib/app-events";
import {
  GENERAL_PROMPTS, JOB_ONLY_BLOCKS, JOB_PROMPTS, defaultContext, startsLight,
  type ContextBlockId, type PublicProvider, type QuickPrompt,
} from "@/lib/llm/catalog";
import type { ContextReport, PublicMessage, PublicThread, ThreadPayload } from "@/lib/llm/threads";
import { cn } from "@/lib/utils";
import { ContextChips, JobPicker, ModelPicker } from "./chat-controls";
import { AssistantBody, ChatMessageView } from "./chat-message";

export { CHATS_CHANGED };
const announce = () => window.dispatchEvent(new Event(CHATS_CHANGED));

const JSON_HEADERS = { "Content-Type": "application/json" };

/**
 * One conversation with a model. Used full-page on /chat and in the drawer on
 * a job page, so the two behave identically.
 *
 * A new chat is a draft until the first message: picking a model or switching
 * context changes local state only, so opening the chat and walking away
 * leaves no empty thread behind.
 */
export function ChatWindow({
  initial,
  providers,
  jobId = null,
  jobLabel = null,
  variant = "page",
  onCreated,
  onDeleted,
}: {
  initial: ThreadPayload | null;
  providers: PublicProvider[];
  /** For a new chat opened from a job. */
  jobId?: string | null;
  jobLabel?: string | null;
  variant?: "page" | "drawer";
  onCreated?: (thread: PublicThread) => void;
  onDeleted?: () => void;
}) {
  const nav = useNavigation();
  const router = useRouter();
  const fallback = providers.find((p) => p.isDefault && p.enabled) ?? providers.find((p) => p.enabled) ?? null;

  const [thread, setThread] = useState<PublicThread | null>(initial?.thread ?? null);
  const [messages, setMessages] = useState<PublicMessage[]>(initial?.messages ?? []);
  const [report, setReport] = useState<ContextReport | null>(initial?.contextReport ?? null);
  /* The job a draft is about: the one it was opened from, or one picked from
     the board before the first message. A saved chat keeps its own on the thread. */
  const [draftJob, setDraftJob] = useState<{ id: string; label: string | null } | null>(
    jobId ? { id: jobId, label: jobLabel } : null,
  );
  const [draft, setDraft] = useState(() => ({
    providerId: fallback?.id ?? null,
    model: fallback?.model ?? "",
    context: defaultContext(Boolean(jobId), startsLight(fallback)) as string[],
  }));
  const [input, setInput] = useState("");
  const [live, setLive] = useState<{ text: string; thinking: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** The reply that streamed in this window just now - a CV in it builds without a press. */
  const [freshId, setFreshId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const liveRef = useRef({ text: "", thinking: "" });
  const frame = useRef<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const box = useRef<HTMLTextAreaElement>(null);

  const theJobId = thread ? thread.jobId : (draftJob?.id ?? null);
  const theJobLabel = thread
    ? thread.job ? `${thread.job.title} - ${thread.job.company}` : thread.jobLabel
    : (draftJob?.label ?? null);
  const providerId = thread ? thread.providerId : draft.providerId;
  const provider = providers.find((p) => p.id === providerId) ?? null;
  const model = thread ? (thread.model ?? provider?.model ?? "") : draft.model;
  // An agent CLI with no model named runs on its own default (lib/agents).
  const hasModel = Boolean(model) || provider?.kind === "AGENT_CLI";
  const context = thread ? thread.context : draft.context;
  const streaming = live !== null;

  /* ---- the size of a draft's context, before there is a thread to ask ---- */
  useEffect(() => {
    if (thread) return;
    let stale = false;
    fetch("/api/chats/context", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ jobId: draftJob?.id ?? null, context: draft.context }),
    })
      .then((r) => r.json())
      .then((j) => !stale && j.blocks && setReport(j))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [thread, draftJob?.id, draft.context]);

  /* ---- keep the newest text in view, unless they have scrolled up to read ---- */
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, live]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const reload = useCallback(async (id: string) => {
    const res = await fetch(`/api/chats/${id}`);
    if (!res.ok) return;
    const p: ThreadPayload = await res.json();
    setThread(p.thread);
    setMessages(p.messages);
    setReport(p.contextReport);
  }, []);

  async function patch(body: Record<string, unknown>) {
    if (!thread) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/chats/${thread.id}`, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not save.");
      setThread(j.thread);
      setReport(j.contextReport);
      announce();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function ensureThread(extraContext: ContextBlockId[] = []): Promise<PublicThread | null> {
    const wanted = [...new Set([...context, ...extraContext])];
    if (thread) {
      if (wanted.length !== context.length) await patch({ context: wanted });
      return thread;
    }
    const res = await fetch("/api/chats", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ jobId: draftJob?.id ?? null, providerId: draft.providerId, model: draft.model, context: wanted }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error ?? "Could not start the chat.");
      return null;
    }
    setThread(j.thread);
    setReport(j.contextReport);
    // The address follows without a navigation, so the stream is not interrupted.
    if (variant === "page") window.history.replaceState(null, "", `/chat/${j.thread.id}`);
    onCreated?.(j.thread);
    announce();
    return j.thread;
  }

  function scheduleLive() {
    if (frame.current != null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      setLive({ ...liveRef.current });
    });
  }

  async function send(opts: { text?: string; regenerate?: boolean; needs?: ContextBlockId[] } = {}) {
    if (streaming) return;
    const content = (opts.text ?? input).trim();
    if (!opts.regenerate && !content) return;
    if (!provider) {
      setError("No AI connection yet. Add one under Settings - AI models.");
      return;
    }
    if (!hasModel) {
      setError("Pick a model above the message box first.");
      return;
    }
    setError(null);
    setNotice(null);

    const t = await ensureThread(opts.needs ?? []);
    if (!t) return;

    const tempId = `tmp-${Date.now()}`;
    if (opts.regenerate) {
      setMessages((ms) => (ms[ms.length - 1]?.role === "ASSISTANT" ? ms.slice(0, -1) : ms));
    } else {
      setInput("");
      setMessages((ms) => [
        ...ms,
        {
          id: tempId, role: "USER", content, thinking: null, providerName: null, model: null,
          inputTokens: null, outputTokens: null, durationMs: null, status: "ok", error: null,
          createdAt: new Date().toISOString(),
        },
      ]);
    }
    stick.current = true;
    liveRef.current = { text: "", thinking: "" };
    setLive({ text: "", thinking: "" });

    const ac = new AbortController();
    abortRef.current = ac;
    let finished = false;
    try {
      const res = await fetch(`/api/chats/${t.id}/messages`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify(opts.regenerate ? { regenerate: true } : { content }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        setError(j.error ?? `The request failed (${res.status}).`);
        setMessages((ms) => {
          const rest = ms.filter((m) => m.id !== tempId);
          return j.userMessage ? [...rest, j.userMessage] : rest;
        });
        if (!j.userMessage && !opts.regenerate) setInput(content);
        finished = true;
        return;
      }

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.type === "start") {
            if (e.userMessage) setMessages((ms) => ms.map((m) => (m.id === tempId ? e.userMessage : m)));
            if (e.dropped > 0) {
              setNotice(
                `${e.dropped} older message${e.dropped === 1 ? " was" : "s were"} left out so the conversation fits this model's window.`,
              );
            }
          } else if (e.type === "text") {
            liveRef.current.text += e.text;
            scheduleLive();
          } else if (e.type === "thinking") {
            liveRef.current.thinking += e.text;
            scheduleLive();
          } else if (e.type === "done" || e.type === "error") {
            finished = true;
            setMessages((ms) => [...ms, e.message]);
            if (e.type === "done" && e.message?.status === "ok") setFreshId(e.message.id);
            if (e.type === "error") setError(e.error);
          }
        }
      }
    } catch (err) {
      if (!ac.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (frame.current != null) cancelAnimationFrame(frame.current);
      frame.current = null;
      abortRef.current = null;
      setLive(null);
      // Stopped, or the connection dropped: the server saved what had arrived.
      if (!finished) setTimeout(() => void reload(t.id), 350);
      announce();
    }
  }

  function setModel(pid: string, m: string) {
    if (thread) void patch({ providerId: pid, model: m });
    else setDraft((d) => ({ ...d, providerId: pid, model: m }));
  }

  function toggle(id: ContextBlockId) {
    const next = context.includes(id) ? context.filter((c) => c !== id) : [...context, id];
    if (thread) void patch({ context: next });
    else setDraft((d) => ({ ...d, context: next }));
  }

  /**
   * Attach one job from the board, or detach it. Attaching switches the advert
   * on and the board off - one job in full replaces the one-line summary of
   * all of them, which is the whole point of picking. Detaching drops the
   * blocks that only mean something with a job.
   */
  function pickJob(job: { id: string; label: string } | null) {
    const next = job
      ? [...new Set([...context.filter((c) => c !== "board"), "job"])]
      : context.filter((c) => !JOB_ONLY_BLOCKS.has(c));
    if (thread) void patch({ jobId: job?.id ?? null, context: next });
    else {
      setDraftJob(job);
      setDraft((d) => ({ ...d, context: next }));
    }
  }

  function quick(p: QuickPrompt) {
    if (p.fillOnly) {
      setInput(p.prompt);
      if (p.needs) {
        const next = [...new Set([...context, ...p.needs])];
        if (thread) void patch({ context: next });
        else setDraft((d) => ({ ...d, context: next }));
      }
      requestAnimationFrame(() => {
        const el = box.current;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      });
      return;
    }
    void send({ text: p.prompt, needs: p.needs });
  }

  const prompts = theJobId ? JOB_PROMPTS : GENERAL_PROMPTS;
  const lastUser = (i: number) => {
    for (let k = i - 1; k >= 0; k--) if (messages[k].role === "USER") return messages[k].content;
    return undefined;
  };

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", variant === "page" && "rounded-panel border border-line bg-surface")}>
      {variant === "page" && (
        <ThreadHeader
          thread={thread}
          jobId={theJobId}
          jobLabel={theJobLabel}
          busy={saving}
          onRename={(title) => patch({ title })}
          onPin={() => patch({ pinned: !thread?.pinned })}
          onArchive={() => patch({ archived: !thread?.archived })}
          onDelete={async () => {
            if (!thread) return;
            await fetch(`/api/chats/${thread.id}`, { method: "DELETE" });
            announce();
            onDeleted?.();
            nav.run("chat-delete", () => router.push("/chat"));
          }}
        />
      )}

      {/* ---- the conversation ---- */}
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        aria-live="polite"
      >
        {messages.length === 0 && !streaming ? (
          <EmptyChat
            hasJob={Boolean(theJobId)}
            jobLabel={theJobLabel}
            provider={provider}
            prompts={prompts}
            onPrompt={quick}
            disabled={!provider || !hasModel}
          />
        ) : (
          <div className="mx-auto max-w-3xl space-y-5">
            {messages.map((m, i) => (
              <ChatMessageView
                key={m.id}
                m={m}
                question={m.role === "ASSISTANT" ? lastUser(i) : undefined}
                jobId={theJobId}
                jobLabel={theJobLabel}
                isLast={i === messages.length - 1 && !streaming}
                busy={streaming}
                fresh={m.id === freshId}
                onRegenerate={() => void send({ regenerate: true })}
              />
            ))}
            {live && (
              <div className="flex gap-2.5">
                <span className="mt-1 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
                  <Bot size={12} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <AssistantBody content={live.text} thinking={live.thinking} live />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ---- the composer ---- */}
      <div className="border-t border-line px-4 pb-3 pt-2.5">
        <div className="mx-auto max-w-3xl space-y-2">
          {error && (
            <p role="alert" className="rounded-control bg-red-500/10 px-3 py-1.5 text-xs leading-snug text-red-200">
              {error}
            </p>
          )}
          {notice && <p className="text-2xs text-amber-300">{notice}</p>}

          <ContextChips
            context={context}
            report={report}
            hasJob={Boolean(theJobId)}
            window={provider?.contextWindow ?? null}
            onToggle={toggle}
            disabled={streaming || saving}
            lead={
              /* On a job page the chat is about that job and nothing else. */
              variant === "page" ? (
                <JobPicker
                  jobId={theJobId}
                  jobLabel={theJobLabel}
                  onPick={pickJob}
                  disabled={streaming || saving}
                />
              ) : undefined
            }
          />

          <div className="flex items-end gap-2 rounded-panel border border-line bg-surface-2 p-2 focus-within:border-line-2">
            <textarea
              ref={box}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              rows={Math.min(10, Math.max(2, input.split("\n").length))}
              placeholder={
                theJobId ? "Ask about this job... (Enter to send, Shift+Enter for a new line)" : "Ask anything... (Enter to send)"
              }
              aria-label="Message"
              className="min-h-[3rem] flex-1 resize-none bg-transparent px-1.5 py-1 text-base leading-relaxed text-fg outline-none placeholder:text-fg-faint"
            />
            {streaming ? (
              <IconButton label="Stop" variant="secondary" onClick={() => abortRef.current?.abort()}>
                <Square size={13} className="fill-current" />
              </IconButton>
            ) : (
              <IconButton
                label="Send"
                variant="primary"
                disabled={!input.trim() || !provider || !hasModel}
                onClick={() => void send()}
              >
                <Send size={14} />
              </IconButton>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ModelPicker
              providers={providers}
              providerId={providerId}
              model={model}
              onChange={setModel}
              disabled={streaming || saving}
            />
            {provider && (
              <span className="flex items-center gap-1 text-2xs text-fg-faint">
                {provider.kind === "AGENT_CLI" ? (
                  <>
                    <SquareTerminal size={11} className="text-violet-300/80" aria-hidden /> Your {provider.name} on its own
                    sign-in, with Waypoint&apos;s tools as{" "}
                    <a href="/settings/agents" className="underline decoration-dotted hover:text-fg-muted">
                      Settings - Agents
                    </a>{" "}
                    allows
                  </>
                ) : provider.local ? (
                  <>
                    <HardDrive size={11} className="text-emerald-400/80" aria-hidden /> Runs on this PC - nothing leaves it
                  </>
                ) : (
                  <>
                    <Cloud size={11} className="text-sky-400/80" aria-hidden /> Sent to {provider.name}, context included, with every message
                  </>
                )}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ parts */

function EmptyChat({
  hasJob,
  jobLabel,
  provider,
  prompts,
  onPrompt,
  disabled,
}: {
  hasJob: boolean;
  jobLabel: string | null;
  provider: PublicProvider | null;
  prompts: QuickPrompt[];
  onPrompt: (p: QuickPrompt) => void;
  disabled: boolean;
}) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center py-6 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-panel bg-accent/12 text-accent">
        <Sparkles size={18} aria-hidden />
      </span>
      <h2 className="mt-3 text-[15px] font-semibold text-fg">
        {hasJob ? "Ask about this job" : "Ask the AI"}
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-fg-subtle">
        {hasJob
          ? `${jobLabel ?? "The job"} is in the context - the advert, its fit assessment and your notes - with the profile files switched on below.`
          : "Your profile files go in as context, so answers are about you rather than about anyone."}
      </p>
      {!provider && (
        <ProgressLink
          href="/settings/ai"
          className="mt-4 rounded-control bg-accent px-3 py-1.5 text-xs font-semibold text-[#06121f] hover:bg-accent-soft"
        >
          Connect a model in Settings
        </ProgressLink>
      )}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {prompts.map((p) => (
          <button
            key={p.label}
            type="button"
            disabled={disabled}
            onClick={() => onPrompt(p)}
            className="rounded-control border border-line bg-surface-2 px-3 py-1.5 text-xs text-fg-muted transition hover:border-line-2 hover:text-fg disabled:opacity-50"
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ThreadHeader({
  thread,
  jobId,
  jobLabel,
  busy,
  onRename,
  onPin,
  onArchive,
  onDelete,
}: {
  thread: PublicThread | null;
  jobId: string | null;
  jobLabel: string | null;
  busy: boolean;
  onRename: (title: string) => void;
  onPin: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(thread?.title ?? "");
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);

  useEffect(() => setTitle(thread?.title ?? ""), [thread?.title]);

  return (
    <div className="flex min-h-[3rem] items-center gap-3 border-b border-line px-4 py-2">
      <div className="min-w-0 flex-1">
        {editing && thread ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (title.trim()) onRename(title.trim());
              setEditing(false);
            }}
          >
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => setEditing(false)}
              className="h-7 w-full rounded-control border border-line bg-surface-2 px-2 text-sm text-fg"
            />
          </form>
        ) : (
          <h1 className="flex items-center gap-1.5 truncate text-sm font-semibold text-fg">
            {thread?.pinned && <Pin size={12} className="text-accent" aria-hidden />}
            {thread?.title ?? "New chat"}
            {thread?.archived && <span className="text-2xs font-normal text-fg-faint">(archived)</span>}
          </h1>
        )}
        {jobLabel &&
          (jobId ? (
            <ProgressLink
              href={`/jobs/${jobId}`}
              className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-2xs text-fg-subtle hover:text-accent-soft"
            >
              <Briefcase size={11} aria-hidden /> {jobLabel}
            </ProgressLink>
          ) : (
            <span className="mt-0.5 inline-flex items-center gap-1 text-2xs text-fg-faint" title="That job was deleted">
              <Briefcase size={11} aria-hidden /> {jobLabel} (deleted)
            </span>
          ))}
      </div>
      {busy && <Loader2 size={13} className="animate-spin text-fg-faint" aria-hidden />}
      {thread && (
        <>
          <button
            ref={anchor}
            type="button"
            title="Chat options"
            aria-label="Chat options"
            aria-expanded={menu}
            onClick={() => setMenu((m) => !m)}
            className="inline-grid h-7 w-7 shrink-0 place-items-center rounded-control text-fg-subtle transition hover:bg-white/5 hover:text-fg"
          >
            <MoreHorizontal size={15} />
          </button>
          <PopoverMenu anchorRef={anchor} open={menu} onClose={() => (setMenu(false), setConfirm(false))} align="right" width={200}>
            <div className="p-1">
              <MenuItem icon={<Pencil size={13} />} onClick={() => (setEditing(true), setMenu(false))}>
                Rename
              </MenuItem>
              <MenuItem icon={thread.pinned ? <PinOff size={13} /> : <Pin size={13} />} onClick={() => (onPin(), setMenu(false))}>
                {thread.pinned ? "Unpin" : "Pin to the top"}
              </MenuItem>
              <MenuItem
                icon={thread.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
                onClick={() => (onArchive(), setMenu(false))}
              >
                {thread.archived ? "Restore" : "Archive"}
              </MenuItem>
              {confirm ? (
                <MenuItem danger icon={<Trash2 size={13} />} onClick={onDelete}>
                  Delete for good?
                </MenuItem>
              ) : (
                <MenuItem danger icon={<Trash2 size={13} />} onClick={() => setConfirm(true)}>
                  Delete
                </MenuItem>
              )}
            </div>
          </PopoverMenu>
        </>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  children,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-chip px-2.5 py-1.5 text-left text-xs transition",
        danger ? "text-red-300 hover:bg-red-500/10" : "text-fg-muted hover:bg-white/5 hover:text-fg",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
