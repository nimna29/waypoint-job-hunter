import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Whether the app's MCP server answers, and how much it may do - Settings >
 * Agents. One AppState row, per database, so a backup carries the choice.
 *
 * Off by default: an agent connected to the app reads job adverts, which are
 * text written by strangers, and a model can be talked into calling a tool by
 * the text it reads. So it is the user's decision to switch it on, and "read
 * only" is there for the times they want an agent to look and never write.
 */

export const MCP_KEY = "mcp";

export const MCP_MODES = ["off", "read", "write"] as const;
export type McpMode = (typeof MCP_MODES)[number];

export const MCP_MODE_META: Record<McpMode, { label: string; blurb: string }> = {
  off: { label: "Off", blurb: "No agent can reach the app. The endpoint answers with a message saying where to turn it on." },
  read: {
    label: "Read only",
    blurb: "Agents can read your jobs, notes, contacts, profile files and the scoring rubric, and change nothing.",
  },
  write: {
    label: "Read and write",
    blurb:
      "Agents can also search the web on your Brave key, import and score jobs, add notes, save cover letters, build a CV, update contacts and re-rank Apply next. Nothing can be deleted, and notes are only ever appended.",
  },
};

type Db = Pick<PrismaClient, "appState">;

export async function getMcpMode(db: Db): Promise<McpMode> {
  try {
    const row = await db.appState.findUnique({ where: { key: MCP_KEY } });
    const mode = (row?.value as { mode?: unknown } | null)?.mode;
    return MCP_MODES.includes(mode as McpMode) ? (mode as McpMode) : "off";
  } catch {
    return "off";
  }
}

export async function setMcpMode(db: Db, mode: McpMode): Promise<McpMode> {
  const value = { mode, changedAt: new Date().toISOString() } as Prisma.InputJsonObject;
  await db.appState.upsert({ where: { key: MCP_KEY }, create: { key: MCP_KEY, value }, update: { value } });
  return mode;
}

/* Which agents have connected, for Settings > Agents - written on initialize
   only, so it costs one write per connection, not one per tool call. */
export const MCP_SEEN_KEY = "mcp-seen";
export type McpClientSeen = { name: string; version?: string; at: string };

export async function recordClient(db: Db, info: unknown): Promise<void> {
  const i = (info ?? {}) as { name?: unknown; version?: unknown };
  const name = typeof i.name === "string" && i.name.trim() ? i.name.trim().slice(0, 80) : "unknown client";
  const version = typeof i.version === "string" ? i.version.slice(0, 40) : undefined;
  try {
    const row = await db.appState.findUnique({ where: { key: MCP_SEEN_KEY } });
    const prior = Array.isArray((row?.value as { clients?: unknown } | null)?.clients)
      ? ((row!.value as { clients: McpClientSeen[] }).clients)
      : [];
    const clients = [{ name, version, at: new Date().toISOString() }, ...prior.filter((c) => c.name !== name)].slice(0, 10);
    const value = { clients } as unknown as Prisma.InputJsonObject;
    await db.appState.upsert({ where: { key: MCP_SEEN_KEY }, create: { key: MCP_SEEN_KEY, value }, update: { value } });
  } catch {
    /* A record of who connected is never worth failing a connection over. */
  }
}

export async function seenClients(db: Db): Promise<McpClientSeen[]> {
  const row = await db.appState.findUnique({ where: { key: MCP_SEEN_KEY } }).catch(() => null);
  const clients = (row?.value as { clients?: unknown } | null)?.clients;
  return Array.isArray(clients) ? (clients as McpClientSeen[]) : [];
}
