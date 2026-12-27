/**
 * The Windows portable build - `npm run dist:portable`, after `electron-builder
 * --win --dir` (or a full `dist:win`) has produced dist/win-unpacked.
 *
 * Writes dist/Waypoint-Job-Hunter-Portable-<version>-win-x64.zip:
 *   Waypoint - Job Hunter/
 *     Waypoint - Job Hunter.exe ...   the unpacked app (the exe is named after productName)
 *     Waypoint Data/README.txt        the folder that switches on portable mode
 *
 * Why a zip and not electron-builder's single-file "portable" .exe: that exe
 * unpacks all ~500 MB (2,800 files) into Temp on EVERY launch, and with
 * Windows Defender scanning each file it took 65-82 seconds to open, measured
 * 2026-11-21. Unzipped once, the same app opens in about 5 seconds, and its
 * data stays in the folder (see dataFolder() in src/main.js).
 *
 * Uses Windows' own tar.exe (bsdtar, in System32 since Windows 10), which
 * writes zip files natively - fast, and nothing to install.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP = path.resolve(HERE, "..");
const DIST = path.join(DESKTOP, "dist");
const UNPACKED = path.join(DIST, "win-unpacked");
const { version, productName } = JSON.parse(fs.readFileSync(path.join(DESKTOP, "package.json"), "utf8"));
const OUT = path.join(DIST, `Waypoint-Job-Hunter-Portable-${version}-win-x64.zip`);
const EXE = `${productName}.exe`;
const TOP = productName;
// Must match PORTABLE_FOLDER in src/main.js. The old "Job Hunter Data" is still
// FOUND there, for anyone who copies theirs in, but is never shipped.
const DATA = "Waypoint Data";
const OLD_DATA = "Job Hunter Data";

if (process.platform !== "win32") {
  console.error("The portable zip is built on Windows (it needs Windows' tar.exe).");
  process.exit(1);
}
if (!fs.existsSync(path.join(UNPACKED, EXE))) {
  console.error(`No ${path.relative(DESKTOP, path.join(UNPACKED, EXE))} - run "npm run pack" or "npm run dist:win" first.`);
  process.exit(1);
}
for (const d of [DATA, OLD_DATA]) {
  if (fs.existsSync(path.join(UNPACKED, d))) {
    // A test run of win-unpacked must never ship someone's database.
    console.error(`dist/win-unpacked has a ${d} folder in it - delete it and rebuild.`);
    process.exit(1);
  }
}

// Stage: move win-unpacked to portable-stage/<productName> (a rename, instant),
// add the marker folder, zip, and always move it back. Windows' tar cannot
// rename paths on the way in (no -s), hence the move.
const stage = path.join(DIST, "portable-stage");
const top = path.join(stage, TOP);
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
fs.rmSync(OUT, { force: true });
const tar = path.join(process.env.SystemRoot ?? "C:/Windows","System32", "tar.exe");
const started = Date.now();
let r;
fs.renameSync(UNPACKED, top);
try {
  fs.mkdirSync(path.join(top, DATA));
  fs.copyFileSync(path.join(DESKTOP, "resources", "portable", "README.txt"), path.join(top, DATA, "README.txt"));
  r = spawnSync(tar, ["-c", "-a", "-f", OUT, "-C", stage, TOP], { stdio: "inherit" });
} finally {
  fs.rmSync(path.join(top, DATA), { recursive: true, force: true });
  fs.renameSync(top, UNPACKED);
  fs.rmSync(stage, { recursive: true, force: true });
}
if (r.status !== 0) {
  console.error(`tar failed (exit ${r.status}).`);
  process.exit(r.status ?? 1);
}
const mb = (fs.statSync(OUT).size / 1024 ** 2).toFixed(0);
console.log(`Wrote ${path.relative(DESKTOP, OUT)} - ${mb} MB, ${((Date.now() - started) / 1000).toFixed(0)}s.`);
