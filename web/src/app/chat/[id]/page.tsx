import { notFound } from "next/navigation";
import { listProviders } from "@/lib/llm/providers";
import { threadPayload } from "@/lib/llm/threads";
import { ChatWindow } from "@/components/chat/chat-window";

export const dynamic = "force-dynamic";
export const metadata = { title: "Chat - Waypoint" };

export default async function ChatThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [payload, providers] = await Promise.all([threadPayload(id), listProviders()]);
  if (!payload) notFound();
  // Keyed on the thread, so moving between chats starts each one fresh.
  return <ChatWindow key={payload.thread.id} initial={payload} providers={providers} />;
}
