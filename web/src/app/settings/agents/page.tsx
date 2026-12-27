import { Bot } from "lucide-react";
import { prisma } from "@/lib/db";
import { getMcpMode, seenClients } from "@/lib/mcp/settings";
import { MCP_TOOLS } from "@/lib/mcp/tools";
import { AgentSettings } from "@/components/settings/agent-settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agents - Settings - Waypoint" };

/**
 * Settings > Agents - the app's MCP server, 2026-11-22 (queue item 2a).
 *
 * Their words: "Is there a way to connect, claude code, codex, or gemini into
 * the app ... if possible we should do that". A coding agent connected here
 * works through the app - the same import, scoring, notes and CV build the
 * buttons use - instead of through npm scripts and psql.
 */
export default async function AgentsSettingsPage() {
  const [mode, clients] = await Promise.all([getMcpMode(prisma), seenClients(prisma)]);
  const tools = MCP_TOOLS.map((t) => ({ name: t.name, title: t.title, write: t.write, description: t.description }));

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <Bot size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Agents</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            Connect a coding agent you already use - Claude Code, Codex or Gemini CLI - to the app. It can then
            read your board and profile, and (if you allow it) import and score jobs, write notes and cover
            letters and build a CV, through the same checks the app&apos;s own buttons use. It works over MCP, the
            Model Context Protocol, and only from this computer.
          </p>
        </div>
      </header>
      <AgentSettings initialMode={mode} clients={clients} tools={tools} />
    </div>
  );
}
