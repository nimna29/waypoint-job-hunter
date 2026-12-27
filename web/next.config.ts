import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Standalone output is a PRODUCTION packaging mode, and this app is only ever
   * run with `next dev` locally plus `npm run build:check` to verify. Leaving it
   * on in development makes Next behave as though it were preparing a build, so
   * it tries to collect static paths for every dynamic-segment route - which is
   * the "Jest worker encountered child process exceptions" overlay that kept
   * appearing over an app whose requests were all returning 200 and 201.
   *
   * Applied only to production builds, so `build:check` is unchanged.
   */
  output: process.env.NODE_ENV === "production" ? "standalone" : undefined,
  // Allows a verification build to use a separate directory so it never
  // clobbers the .next that `next dev` is actively serving from.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Trace the standalone server from web/ itself, wherever the checkout sits.
  // Left alone, Next takes the folder of the nearest lockfile ABOVE web/, and a
  // stray package-lock.json in a parent folder buried server.js deep inside
  // .next-desktop/standalone and broke the desktop build (found building a
  // clone under %TEMP%, 2026-11-21).
  outputFileTracingRoot: __dirname,

  /**
   * pdf-parse embeds a full PDF.js distribution. Letting webpack trace and
   * bundle it crashes the Next build worker ("Jest worker encountered child
   * process exceptions") and makes compilation very slow. It is a plain
   * CommonJS dependency that only ever runs on the server, so require it at
   * runtime instead of bundling it.
   */
  /**
   * adm-zip is the same story, added 2026-08-22 for the .docx builders. It is
   * server-only CommonJS that reads and writes binary zip entries, and letting
   * webpack bundle it reproduces the identical "Jest worker encountered child
   * process exceptions" crash with EPIPE from the compile worker.
   *
   * The rule this establishes: any server-only CommonJS dependency handling
   * binaries belongs in this list, not in the bundle.
   */
  serverExternalPackages: ["pdf-parse", "adm-zip"],

  experimental: { serverActions: { bodySizeLimit: "25mb" } },

  /**
   * Browser-side protections for an app with no login (security review,
   * 2026-11-21; src/middleware.ts is the server side):
   *   - no other site may frame it, so it cannot be overlaid and clicked
   *     through (clickjacking a Delete or an import);
   *   - the browser never guesses a type and runs an upload as a page;
   *   - links out do not tell job sites the app's address;
   *   - of the powerful features, only the microphone (speaking practice).
   */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)" },
        ],
      },
    ];
  },
};

export default nextConfig;
