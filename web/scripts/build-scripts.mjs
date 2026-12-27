/**
 * Bundle every script in web/scripts into one JavaScript file each, for the
 * packaged app - `npm run build:scripts`. Added 2026-11-21.
 *
 * A clone runs the scripts as TypeScript through tsx. The desktop app ships no
 * TypeScript toolchain, so each script becomes dist/scripts/<name>.cjs, with
 * its imports (src/lib, adm-zip, zod...) inlined, and src/lib/tasks.ts runs it
 * on the app's own Node when JOBHUNTER_SCRIPTS_DIR points at that folder.
 *
 * Left out of the bundle, and loaded from node_modules at run time:
 *   @prisma/client - it loads a native query engine that cannot be inlined
 *   pdf-parse      - it carries a whole PDF.js build (see next.config.ts)
 *
 * The PowerShell helpers are copied alongside, because build-cv-docx looks for
 * page-count.ps1 next to itself.
 *
 *   node scripts/build-scripts.mjs           build
 *   node scripts/build-scripts.mjs --check   build, then run `vault --help` from the bundle
 */
import { build } from "esbuild";
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, "..");
const OUT = path.join(WEB, "dist", "scripts");

/** Files under scripts/ that are libraries, not commands. */
const LIBRARIES = new Set(["sources/lib.ts", "sources/titles.ts"]);

function entries() {
  const out = [];
  for (const dir of ["", "sources"]) {
    for (const f of fs.readdirSync(path.join(HERE, dir))) {
      const rel = dir ? `${dir}/${f}` : f;
      if (f.endsWith(".ts") && !LIBRARIES.has(rel)) out.push(path.join(HERE, rel));
    }
  }
  return out;
}

const started = Date.now();
fs.rmSync(OUT, { recursive: true, force: true });

const list = entries();
await build({
  entryPoints: list,
  outbase: HERE,
  outdir: OUT,
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  tsconfig: path.join(WEB, "tsconfig.json"),
  external: ["@prisma/client", ".prisma/client", "pdf-parse"],
  logLevel: "warning",
  legalComments: "none",
});

let copied = 0;
for (const dir of ["", "sources"]) {
  for (const f of fs.readdirSync(path.join(HERE, dir))) {
    if (!f.endsWith(".ps1")) continue;
    fs.mkdirSync(path.join(OUT, dir), { recursive: true });
    fs.copyFileSync(path.join(HERE, dir, f), path.join(OUT, dir, f));
    copied++;
  }
}

const bytes = list.reduce((n, f) => {
  const rel = path.relative(HERE, f).replace(/\.ts$/, ".cjs");
  return n + fs.statSync(path.join(OUT, rel)).size;
}, 0);
console.log(
  `Bundled ${list.length} scripts (${(bytes / 1024 ** 2).toFixed(1)} MB) and ${copied} PowerShell helpers into ` +
    `${path.relative(WEB, OUT)} in ${((Date.now() - started) / 1000).toFixed(1)}s.`,
);

if (process.argv.includes("--check")) {
  const r = spawnSync(process.execPath, [path.join(OUT, "vault.cjs"), "status"], { cwd: WEB, encoding: "utf8" });
  const tail = `${r.stdout}${r.stderr}`.trim().split("\n").slice(-3).join("\n");
  console.log(r.status === 0 ? `Check: vault.cjs runs.\n${tail}` : `Check FAILED (exit ${r.status}):\n${tail}`);
  process.exit(r.status ?? 1);
}
