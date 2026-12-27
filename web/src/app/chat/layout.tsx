import { listThreads } from "@/lib/llm/threads";
import { ThreadList } from "@/components/chat/thread-list";

export const dynamic = "force-dynamic";

/**
 * The AI chat tab, 2026-11-08. The thread list stays put while the
 * conversation beside it changes, so it lives in the layout.
 */
export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  const threads = await listThreads();
  return (
    <div className="grid h-[calc(100vh-7.5rem)] min-h-[32rem] gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div className="hidden min-h-0 lg:flex lg:flex-col">
        <ThreadList initial={threads} />
      </div>
      <div className="flex min-h-0 flex-col">{children}</div>
    </div>
  );
}
