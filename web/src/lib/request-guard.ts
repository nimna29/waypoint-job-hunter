/**
 * Only this computer, and only the app's own pages, may use the app - it has
 * no login. Found in the security review before v1.0.0, 2026-11-21:
 *
 * 1. CROSS-SITE REQUESTS. Any website open in the same browser can send a POST
 *    to http://127.0.0.1:<port>/api/... A text/plain body needs no CORS
 *    preflight, and `req.json()` parses it anyway. One such request to
 *    /api/llm/test could make the server send any environment variable (an
 *    API key, DATABASE_URL) as a bearer token to the attacker's address.
 *    So a request that changes anything must come from the app's own pages:
 *    Sec-Fetch-Site same-origin (or none - typed by the user), and an Origin,
 *    when sent, naming this very host.
 *
 * 2. DNS REBINDING. A page on evil.example can re-point that name at
 *    127.0.0.1 and then read every page and API here as if same-origin. The
 *    Host header still says evil.example, so only loopback names are served:
 *    localhost, 127.0.0.1 and [::1], plus anything in JOBHUNTER_ALLOWED_HOSTS
 *    (comma-separated) for someone who puts the app behind their own
 *    authenticating reverse proxy.
 *
 * Requests from scripts and curl send neither browser header and pass; they
 * already run on this computer.
 *
 * Used by src/middleware.ts for every request, and called directly by the two
 * upload routes the middleware leaves alone (see the matcher there).
 */

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]", "::1"];
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function allowedHosts(): Set<string> {
  const extra = (process.env.JOBHUNTER_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...LOOPBACK, ...extra]);
}

/** "localhost:37370" -> "localhost", "[::1]:37370" -> "[::1]". */
function hostname(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0];
}

function refuse(why: string): Response {
  return new Response(`Refused: ${why}\n`, {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** A 403 for a request that must not be served, or null to carry on. */
export function guardRequest(req: Request): Response | null {
  const host = req.headers.get("host") ?? "";
  if (!allowedHosts().has(hostname(host))) {
    return refuse(
      `this app only answers to localhost (asked for "${host}"). ` +
        "Behind your own reverse proxy, list its name in JOBHUNTER_ALLOWED_HOSTS.",
    );
  }

  if (!SAFE_METHODS.has(req.method)) {
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") {
      return refuse("a change was requested by another website.");
    }
    const origin = req.headers.get("origin");
    if (origin) {
      let originHost: string | null = null;
      try {
        originHost = new URL(origin).host.toLowerCase();
      } catch {
        /* "null" or garbage */
      }
      if (originHost !== host.toLowerCase()) {
        return refuse("a change was requested by another website.");
      }
    }
  }
  return null;
}
