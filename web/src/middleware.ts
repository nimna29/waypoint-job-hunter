import { NextResponse, type NextRequest } from "next/server";
import { guardRequest } from "@/lib/request-guard";

/**
 * Every request passes through lib/request-guard.ts: loopback hosts only, and
 * no change requested by another website. Why, in that file.
 */
export function middleware(req: NextRequest) {
  return guardRequest(req) ?? NextResponse.next();
}

export const config = {
  // Node.js middleware (stable in Next 15.5) reads JOBHUNTER_ALLOWED_HOSTS at
  // run time; the edge runtime would freeze it at build time.
  runtime: "nodejs",
  /*
   * Everything, pages included (rebinding reads pages as well as the API) -
   * except the two routes that take a large upload. With middleware in front
   * of a route, Next buffers a copy of the request body for it and CUTS THE
   * BODY OFF AT 10 MB (middlewareClientMaxBodySize), and the streamed body the
   * backup import reads did not arrive at all - found testing this guard,
   * 2026-11-21. Those two call guardRequest() themselves instead.
   */
  matcher: "/((?!_next/static|_next/image|api/backup/import$|api/jobs/[^/]+/attachments$).*)",
};
