import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { MCP_MODES, getMcpMode, seenClients, setMcpMode } from "@/lib/mcp/settings";

export const dynamic = "force-dynamic";

/** GET /api/settings/agents - the MCP server's mode and who has connected. */
export async function GET() {
  return NextResponse.json({ mode: await getMcpMode(prisma), clients: await seenClients(prisma) });
}

const body = z.object({ mode: z.enum(MCP_MODES) });

/** PUT /api/settings/agents { mode: "off" | "read" | "write" } */
export async function PUT(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "mode must be off, read or write" }, { status: 400 });
  return NextResponse.json({ mode: await setMcpMode(prisma, parsed.data.mode) });
}
