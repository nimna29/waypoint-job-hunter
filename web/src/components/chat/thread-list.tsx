"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { Briefcase, MessageSquarePlus, Pin, Search } from "lucide-react";
import { ProgressLink } from "@/components/navigation-progress";
import type { ThreadListItem } from "@/lib/llm/threads";
import { cn, relativeDays } from "@/lib/utils";
import { CHATS_CHANGED } from "./chat-window";

/**
 * Every chat, newest first. It refetches itself when a chat changes anywhere
 * on the page, so a new chat or a fresh reply moves to the top without a reload.
 */
export function ThreadList({ initial }: { initial: ThreadListItem[] }) {
  const pathname = usePathname();
  const activeId = pathname.startsWith("/chat/") ? pathname.slice(6) : null;
  const [threads, setThreads] = useState(initial);
  const [archived, setArchived] = useState(false);
  const [q, setQ] = useState("");

  useEffect(() => {
    let stale = false;
    const load = () =>
      fetch(`/api/chats${archived ? "?archived=1" : ""}`)
        .then((r) => r.json())
        .then((j) => !stale && setThreads(j.threads ?? []))
        .catch(() => {});
    void load();
    window.addEventListener(CHATS_CHANGED, load);
    return () => {
      stale = true;
      window.removeEventListener(CHATS_CHANGED, load);
    };
  }, [archived]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return threads;
    return threads.filter((t) =>
      [t.title, t.jobLabel ?? "", t.preview].some((s) => s.toLowerCase().includes(needle)),
    );
  }, [threads, q]);

  return (
    <aside className="flex min-h-0 flex-col rounded-panel border border-line bg-surface">
      <div className="space-y-2 border-b border-line p-3">
        <ProgressLink
          href="/chat"
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-control bg-accent text-xs font-semibold text-[#06121f] transition hover:bg-accent-soft"
        >
          <MessageSquarePlus size={14} aria-hidden /> New chat
        </ProgressLink>
        <label className="flex h-8 items-center gap-1.5 rounded-control border border-line bg-surface-2 px-2">
          <Search size={13} className="text-fg-faint" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search chats"
            aria-label="Search chats"
            className="min-w-0 flex-1 bg-transparent text-xs text-fg outline-none placeholder:text-fg-faint"
          />
        </label>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {shown.length === 0 && (
          <li className="px-3 py-6 text-center text-xs text-fg-faint">
            {q ? "No chat matches." : archived ? "Nothing archived." : "No chats yet."}
          </li>
        )}
        {shown.map((t) => (
          <li key={t.id}>
            <ProgressLink
              href={`/chat/${t.id}`}
              aria-current={t.id === activeId ? "page" : undefined}
              className={cn(
                "block rounded-control px-2.5 py-2 transition",
                t.id === activeId ? "bg-white/[0.07]" : "hover:bg-white/[0.04]",
              )}
            >
              <span className="flex items-center gap-1.5">
                {t.pinned && <Pin size={11} className="shrink-0 text-accent" aria-hidden />}
                <span className="truncate text-xs font-medium text-fg">{t.title}</span>
                <span className="ml-auto shrink-0 text-2xs text-fg-faint">{relativeDays(t.updatedAt)}</span>
              </span>
              {t.jobLabel && (
                <span className={cn("mt-0.5 flex items-center gap-1 truncate text-2xs", t.jobGone ? "text-fg-faint" : "text-sky-300/80")}>
                  <Briefcase size={10} className="shrink-0" aria-hidden />
                  <span className="truncate">{t.jobLabel}</span>
                </span>
              )}
              {t.preview && <span className="mt-0.5 block truncate text-2xs text-fg-faint">{t.preview}</span>}
            </ProgressLink>
          </li>
        ))}
      </ul>

      <div className="border-t border-line px-3 py-2">
        <button
          type="button"
          onClick={() => setArchived((a) => !a)}
          className="text-2xs text-fg-faint transition hover:text-fg-muted"
        >
          {archived ? "Back to current chats" : "Show archived chats"}
        </button>
      </div>
    </aside>
  );
}
