/**
 * Build the web app into desktop/build/web, ready for Electron to run and for
 * electron-builder to package - `npm run prepare:web`.
 *
 * Safe beside a running `npm run dev`:
 *   - Next builds into its own folder (.next-desktop), never .next, so the dev
 *     server keeps its CSS (CLAUDE.md: never run a plain `next build` under it);
 *   - `prisma generate` is NOT run - the dev server holds the query engine open
 *     on Windows and generate fails half-way (CLAUDE.md, 2026-09-01). The
 *     client that is already generated is the one that ships.
 *
 * And safe to publish:
 *   - DATABASE_URL points at nothing during the build, so no page can be
 *     prerendered with real data from the developer's database;
 *   - every .env, .llm-secret and config file is removed from the output, and
 *     the build fails if one survives.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP = path.resolve(HERE, "..");
const WEB = path.resolve(DESKTOP, "..", "web");
const DIST = ".next-desktop";
const OUT = path.join(DESKTOP, "build", "web");
const started = Date.now();

function step(label, cmd, args, env = {}) {
  console.log(`\n> ${label}`);
  const r = spawnSync(cmd, args, { cwd: WEB, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0) {
    console.error(`\n${label} failed (exit ${r.status}).`);
    process.exit(r.status ?? 1);
  }
}

const copy = (from, to) => fs.cpSync(from, to, { recursive: true, dereference: true });

// 1. The scripts the server runs (Back up DB, Build my CV), bundled.
step("Bundling the scripts", process.execPath, ["scripts/build-scripts.mjs"]);

// 2. Next.js, standalone, into its own folder. A build rewrites next-env.d.ts
//    to point at its own dist folder; put it back so git sees no change.
const nextEnv = path.join(WEB, "next-env.d.ts");
const nextEnvBefore = fs.existsSync(nextEnv) ? fs.readFileSync(nextEnv) : null;
process.on("exit", () => nextEnvBefore && fs.writeFileSync(nextEnv, nextEnvBefore));
step("Building the web app", process.execPath, ["node_modules/next/dist/bin/next", "build"], {
  NODE_ENV: "production",
  NEXT_DIST_DIR: DIST,
  NEXT_TELEMETRY_DISABLED: "1",
  // Nothing listens on port 1: a page that tries to read data at build time
  // fails loudly instead of baking someone's jobs into the installer.
  DATABASE_URL: "postgresql://build:build@127.0.0.1:1/none?schema=public",
});

// 3. Assemble. The standalone server sits at standalone/ or, when Next traces
//    from a folder above web/, at standalone/web/.
const standalone = path.join(WEB, DIST, "standalone");
const serverRoot = fs.existsSync(path.join(standalone, "server.js")) ? standalone : path.join(standalone, "web");
if (!fs.existsSync(path.join(serverRoot, "server.js"))) {
  console.error(`No server.js under ${standalone} - is output: "standalone" still set in next.config.ts?`);
  process.exit(1);
}
console.log(`\n> Assembling ${path.relative(DESKTOP, OUT)}`);
fs.rmSync(OUT, { recursive: true, force: true });
copy(serverRoot, OUT);
if (serverRoot !== standalone) {
  // Hoisted node_modules from the folder above.
  const hoisted = path.join(standalone, "node_modules");
  if (fs.existsSync(hoisted)) copy(hoisted, path.join(OUT, "node_modules"));
}
copy(path.join(WEB, DIST, "static"), path.join(OUT, DIST, "static"));
if (fs.existsSync(path.join(WEB, "public"))) copy(path.join(WEB, "public"), path.join(OUT, "public"));
copy(path.join(WEB, "dist", "scripts"), path.join(OUT, "dist", "scripts"));
fs.mkdirSync(path.join(OUT, "prisma"), { recursive: true });
copy(path.join(WEB, "prisma", "migrations"), path.join(OUT, "prisma", "migrations"));
fs.copyFileSync(path.join(WEB, "prisma", "schema.prisma"), path.join(OUT, "prisma", "schema.prisma"));

// 4. The Prisma client and EVERY native engine it was generated with. Tracing
//    picks up one; a Linux build is generated with several (one per OpenSSL
//    flavour - see the desktop workflow) and Prisma chooses at run time.
const engineDir = path.join(OUT, "node_modules", ".prisma", "client");
const generated = path.join(WEB, "node_modules", ".prisma", "client");
if (!fs.existsSync(path.join(engineDir, "index.js"))) {
  console.log("  Prisma client not traced - copying the generated client in.");
  copy(generated, engineDir);
}
const isEngine = (f) => /query_engine/.test(f) && !/\.tmp/.test(f) && !/_bg\./.test(f);
for (const f of fs.readdirSync(generated).filter(isEngine)) {
  if (!fs.existsSync(path.join(engineDir, f))) fs.copyFileSync(path.join(generated, f), path.join(engineDir, f));
}
const engines = fs.readdirSync(engineDir).filter(isEngine);
if (!engines.length) {
  console.error("No Prisma query engine in the output - run `npx prisma generate` in web/.");
  process.exit(1);
}
console.log(`  Prisma engines: ${engines.join(", ")}`);
// PDF text extraction: pdf-parse -> pdfjs-dist, which loads its worker file
// and @napi-rs/canvas with runtime imports that tracing cannot see. Traced,
// both were missing, and EVERY uploaded PDF extracted no text ("DOMMatrix is
// not defined", then "Setting up fake worker failed") - found in the first
// desktop test, 2026-11-21. So these packages ship whole.
for (const pkg of ["pdf-parse", "pdfjs-dist", "@napi-rs"]) {
  const from = path.join(WEB, "node_modules", pkg);
  if (!fs.existsSync(from)) {
    console.error(`web/node_modules/${pkg} is missing - PDF text extraction would fail. Run npm install in web/.`);
    process.exit(1);
  }
  fs.rmSync(path.join(OUT, "node_modules", pkg), { recursive: true, force: true });
  copy(from, path.join(OUT, "node_modules", pkg));
}
for (const pkg of ["@prisma/client"]) {
  if (!fs.existsSync(path.join(OUT, "node_modules", pkg))) {
    console.log(`  ${pkg} not traced - copying it in.`);
    copy(path.join(WEB, "node_modules", pkg), path.join(OUT, "node_modules", pkg));
  }
}

// 5. Weight the server never uses (measured 2026-11-21, ~60 MB of 176):
//    - source maps - 29 MB in the PDF packages alone;
//    - sharp and its libvips (@img) - Next's image optimiser, and the app has no
//      next/image; Next falls back without it;
//    - typescript - traced in, never loaded by the standalone server (its
//      config is compiled into server.js).
let trimmed = 0;
(function dropMaps(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) dropMaps(p);
    else if (e.name.endsWith(".map")) {
      trimmed += fs.statSync(p).size;
      fs.rmSync(p);
    }
  }
})(path.join(OUT, "node_modules"));
for (const pkg of ["sharp", "@img", "typescript"]) {
  const dir = path.join(OUT, "node_modules", pkg);
  if (!fs.existsSync(dir)) continue;
  (function measure(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) measure(p);
      else trimmed += fs.statSync(p).size;
    }
  })(dir);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`  Trimmed ${(trimmed / 1024 ** 2).toFixed(0)} MB the server never loads.`);

// 6. Nothing secret or personal may ship.
const BANNED = [/^\.env(\..*)?$/, /^\.llm-secret$/, /^job-hunter\.config\.json$/, /^\.vault-state\.json$/, /\.log$/];
const removed = [];
(function sweep(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sweep(p);
    else if (BANNED.some((re) => re.test(e.name)) && !/node_modules[\\/]/.test(path.relative(OUT, p))) {
      fs.rmSync(p);
      removed.push(path.relative(OUT, p));
    }
  }
})(OUT);
if (removed.length) console.log(`  Removed from the package: ${removed.join(", ")}`);
const leftover = fs.readdirSync(OUT).filter((f) => BANNED.some((re) => re.test(f)));
if (leftover.length) {
  console.error(`Refusing to continue - secret files in the output: ${leftover.join(", ")}`);
  process.exit(1);
}

let bytes = 0;
let files = 0;
(function size(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) size(p);
    else {
      bytes += fs.statSync(p).size;
      files++;
    }
  }
})(OUT);
console.log(
  `\nReady: ${path.relative(DESKTOP, OUT)} - ${files} files, ${(bytes / 1024 ** 2).toFixed(0)} MB, ` +
    `${((Date.now() - started) / 1000).toFixed(0)}s.`,
);
