import { prisma } from "@/lib/db";
import { listProviders } from "@/lib/llm/providers";
import { ChatWindow } from "@/components/chat/chat-window";

export const dynamic = "force-dynamic";
export const metadata = { title: "Chat - Waypoint" };

/**
 * A new chat. `?job=<id>` starts one about that job, which is how the job
 * page's "open full page" gets here before a message has been sent.
 */
export default async function NewChatPage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const { job: jobParam } = await searchParams;
  const [providers, job] = await Promise.all([
    listProviders(),
    jobParam ? prisma.job.findUnique({ where: { id: jobParam }, select: { id: true, title: true, company: true } }) : null,
  ]);
  return (
    <ChatWindow
      key={`new-${job?.id ?? ""}`}
      initial={null}
      providers={providers}
      jobId={job?.id ?? null}
      jobLabel={job ? `${job.title} - ${job.company}` : null}
    />
  );
}
