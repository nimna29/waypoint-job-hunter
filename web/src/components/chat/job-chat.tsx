"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2, Sparkles, X } from "lucide-react";
import { ProgressLink } from "@/components/navigation-progress";
import { IconButton, buttonClass } from "@/components/ui";
import type { PublicProvider } from "@/lib/llm/catalog";
import type { ThreadListItem, ThreadPayload } from "@/lib/llm/threads";
import { relativeDays } from "@/lib/utils";
import { CHATS_CHANGED, ChatWindow } from "./chat-window";

/**
 * "Ask AI" on a job page: a chat about this job in a panel down the right-hand
 * side, so the advert stays readable beside it.
 *
 * Their words, 2026-11-08: "the LLM chat can be trigger within a job window,
 * which will automatically can link to the job details". The chat is linked to
 * the job and the job goes into its context, so there is nothing to paste.
 *
 * Not a modal: the page underneath stays usable, and closing the panel only
 * hides it, so a reply that is still streaming carries on and is saved.
 */
export function JobChatButton({
  jobId,
  jobLabel,
  providers,
}: {
  jobId: string;
  jobLabel: string;
  providers: PublicProvider[];
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [threads, setThreads] = useState<ThreadListItem[] | null>(null);
  /** The chat on screen. "new" is a draft; null while loading. */
  const [mountKey, setMountKey] = useState<string | null>(null);
  const [payload, setPayload] = useState<ThreadPayload | null>(null);
  /** The thread a draft became once its first message went - for the full-page link. */
  const [currentId, setCurrentId] = useState<string | null>(null);

  async function loadThreads() {
    const r = await fetch(`/api/chats?jobId=${jobId}`);
    const j = await r.json();
    setThreads(j.threads ?? []);
    return (j.threads ?? []) as ThreadListItem[];
  }

  async function show(id: string) {
    setMountKey(null);
    if (id === "new") {
      setPayload(null);
      setCurrentId(null);
      setMountKey(`new-${Date.now()}`);
      return;
    }
    const r = await fetch(`/api/chats/${id}`);
    if (!r.ok) return show("new");
    setPayload(await r.json());
    setCurrentId(id);
    setMountKey(id);
  }

  async function openPanel() {
    setOpen(true);
    if (mounted) return;
    setMounted(true);
    const list = await loadThreads().catch(() => []);
    await show(list[0]?.id ?? "new");
  }

  /*
   * Make room for the panel rather than covering the page (2026-11-09: the
   * header buttons and the right of the advert sat underneath it). On a laptop
   * or desktop screen the page narrows beside the panel - the rule is in
   * globals.css under "Ask AI panel". Below 1024px it still overlays: half a
   * tablet's width is too narrow for either side to be read.
   */
  useEffect(() => {
    const html = document.documentElement;
    if (open) html.dataset.sidePanel = "open";
    else delete html.dataset.sidePanel;
    return () => {
      delete html.dataset.sidePanel;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="dialog"],[role="alertdialog"]')) setOpen(false);
    };
    const onChange = () => void loadThreads().catch(() => {});
    window.addEventListener("keydown", onKey);
    window.addEventListener(CHATS_CHANGED, onChange);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(CHATS_CHANGED, onChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : void openPanel())}
        aria-expanded={open}
        className={buttonClass("secondary", "lg")}
        title="Chat with an AI model about this job"
      >
        <Sparkles size={14} className="text-accent" aria-hidden /> Ask AI
      </button>

      {mounted && (
        <section
          aria-label="AI chat about this job"
          aria-hidden={!open}
          className={`${open ? "flex" : "hidden"} fixed bottom-0 right-0 top-14 z-30 w-[var(--side-panel-w)] flex-col border-l border-line bg-canvas shadow-2xl shadow-black/50`}
        >
          <header className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
            <Sparkles size={14} className="shrink-0 text-accent" aria-hidden />
            <select
              aria-label="Which chat"
              value={mountKey?.startsWith("new-") ? (currentId ?? "new") : (mountKey ?? "")}
              onChange={(e) => void show(e.target.value)}
              className="h-7 min-w-0 flex-1 truncate rounded-control border border-line bg-surface-2 px-2 text-xs text-fg"
            >
              <option value="new">New chat about this job</option>
              {(threads ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} · {relativeDays(t.updatedAt)}
                </option>
              ))}
            </select>
            <ProgressLink
              href={currentId ? `/chat/${currentId}` : `/chat?job=${jobId}`}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-control px-2 text-2xs text-fg-subtle transition hover:bg-white/5 hover:text-fg"
              title="Open this chat on the Chat tab"
            >
              Full page <ExternalLink size={11} aria-hidden />
            </ProgressLink>
            <IconButton label="Close (Esc)" size="sm" onClick={() => setOpen(false)}>
              <X size={15} />
            </IconButton>
          </header>

          {mountKey ? (
            <ChatWindow
              key={mountKey}
              variant="drawer"
              initial={payload}
              providers={providers}
              jobId={jobId}
              jobLabel={jobLabel}
              onCreated={(t) => setCurrentId(t.id)}
            />
          ) : (
            <div className="grid flex-1 place-items-center text-fg-faint">
              <Loader2 size={16} className="animate-spin" aria-label="Loading" />
            </div>
          )}
        </section>
      )}
    </>
  );
}
