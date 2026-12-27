import { prisma } from "@/lib/db";
import { getMcpMode, recordClient } from "@/lib/mcp/settings";
import { INVALID_REQUEST, PARSE_ERROR, handleMessage, jsonRpcError } from "@/lib/mcp/protocol";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Waypoint MCP server - Streamable HTTP, stateless, at /api/mcp.
 *
 *   claude mcp add --transport http waypoint http://127.0.0.1:37370/api/mcp
 *
 * It sits behind the same guard as every other route (src/middleware.ts):
 * loopback Host names only, so DNS rebinding cannot reach it, and no POST
 * from another website. Agents on this computer send neither browser header
 * and pass. Off until the user turns it on in Settings > Agents.
 */

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const MAX_BODY = 8 * 1024 * 1024;

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

export async function POST(req: Request) {
  const mode = await getMcpMode(prisma);
  if (mode === "off") {
    return reply(
      jsonRpcError(null, INVALID_REQUEST, "Waypoint's MCP server is switched off. Turn it on in the app: Settings > Agents."),
      403,
    );
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY) return reply(jsonRpcError(null, INVALID_REQUEST, "Request too large (8 MB at most)."), 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply(jsonRpcError(null, PARSE_ERROR, "The body is not JSON."), 400);
  }

  const messages = Array.isArray(body) ? body : [body];
  if (!messages.length) return reply(jsonRpcError(null, INVALID_REQUEST, "Empty batch."), 400);

  const out = [];
  for (const m of messages) {
    if (m && typeof m === "object" && (m as { method?: unknown }).method === "initialize") {
      await recordClient(prisma, (m as { params?: { clientInfo?: unknown } }).params?.clientInfo);
    }
    const r = await handleMessage(m as never, mode);
    if (r) out.push(r);
  }
  // Only notifications: accepted, nothing to say.
  if (!out.length) return new Response(null, { status: 202 });
  return reply(Array.isArray(body) ? out : out[0]);
}

/* No server-to-client stream and no sessions: the spec's answer is 405. */
const notAllowed = () =>
  new Response("This MCP server answers POST only (stateless Streamable HTTP).\n", {
    status: 405,
    headers: { Allow: "POST", "Content-Type": "text/plain; charset=utf-8" },
  });
export const GET = notAllowed;
export const DELETE = notAllowed;
