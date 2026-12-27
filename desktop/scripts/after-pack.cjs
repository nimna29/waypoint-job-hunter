/**
 * electron-builder afterPack hook, run after packing and before signing.
 *
 * 1. Put the web app's node_modules back.
 *
 * electron-builder copies build/web to resources/web through extraResources,
 * but it silently drops every node_modules folder on the way, whatever the
 * filter says (found 2026-11-21: the packaged server died with "Cannot find
 * module 'next'"). The Next.js standalone server cannot run without its traced
 * node_modules, so this copies them in.
 *
 * 2. Make the bundled Postgres whole and small (macOS and Linux).
 *    - The Linux package lists its library symlinks (libpq.so.5 -> libpq.so.5.17
 *      and so on) in pg-symlinks.json and recreates them on npm install. If
 *      packing dropped or flattened any, they are recreated here.
 *    - The macOS package ships each library three times as full copies
 *      (libicudata.dylib, .68.dylib, .68.2.dylib - 55 MB each), 274 MB of lib/.
 *      Byte-identical files in one folder become relative symlinks to a single
 *      copy, which is what the loader expects anyway.
 *    - The three programs are marked executable.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function hashFile(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function fixPostgres(pg, platform) {
  const exe = platform === "win32" ? ".exe" : "";
  for (const bin of ["postgres", "initdb", "pg_ctl"]) {
    const file = path.join(pg, "bin", bin + exe);
    if (!fs.existsSync(file)) throw new Error(`afterPack: postgres/bin/${bin}${exe} is missing`);
    if (platform !== "win32") fs.chmodSync(file, 0o755);
  }
  if (platform === "win32") return;

  // Recreate any listed symlink that is missing.
  let made = 0;
  const listed = path.join(pg, "pg-symlinks.json");
  const links = fs.existsSync(listed) ? JSON.parse(fs.readFileSync(listed, "utf8")) : [];
  for (const { source, target } of links) {
    const src = path.join(pg, source.replace(/^native\//, ""));
    const dst = path.join(pg, target.replace(/^native\//, ""));
    if (fs.existsSync(dst) || !fs.existsSync(src)) continue;
    fs.symlinkSync(path.relative(path.dirname(dst), src), dst);
    made++;
  }

  // Byte-identical copies in one folder -> one file plus relative symlinks.
  let saved = 0;
  (function dedupe(dir) {
    const groups = new Map();
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) dedupe(p);
      else if (e.isFile()) {
        const size = fs.statSync(p).size;
        if (size < 64 * 1024) continue;
        const key = `${size}:${hashFile(p)}`;
        groups.set(key, [...(groups.get(key) ?? []), e.name]);
      }
    }
    for (const names of groups.values()) {
      if (names.length < 2) continue;
      // Keep the most specific name (libicudata.68.2.dylib), link the rest to it.
      const keep = [...names].sort((a, b) => b.length - a.length || a.localeCompare(b))[0];
      for (const n of names) {
        if (n === keep) continue;
        const p = path.join(dir, n);
        saved += fs.statSync(p).size;
        fs.rmSync(p);
        fs.symlinkSync(keep, p);
      }
    }
  })(path.join(pg, "lib"));
  console.log(
    `  • postgres libraries  symlinks recreated=${made}  duplicates linked=${(saved / 1024 ** 2).toFixed(0)} MB`,
  );
}

exports.default = async function afterPack(context) {
  const { appOutDir, electronPlatformName, packager } = context;
  const resources =
    electronPlatformName === "darwin"
      ? path.join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Resources")
      : path.join(appOutDir, "resources");

  const from = path.resolve(__dirname, "..", "build", "web", "node_modules");
  const to = path.join(resources, "web", "node_modules");
  if (!fs.existsSync(from)) throw new Error(`No ${from} - run "npm run prepare:web" first.`);

  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true, dereference: true });

  for (const must of ["next/package.json", "@prisma/client/package.json", ".prisma/client/index.js"]) {
    if (!fs.existsSync(path.join(to, must))) throw new Error(`afterPack: ${must} is missing from ${to}`);
  }
  console.log(`  • web node_modules copied  to=${path.relative(appOutDir, to)}`);

  fixPostgres(path.join(resources, "postgres"), electronPlatformName);
};
