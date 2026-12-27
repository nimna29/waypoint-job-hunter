import fs from "fs";
import os from "os";
import path from "path";
import { NextResponse } from "next/server";
import { DATA_ROOT } from "@/lib/paths";

export const dynamic = "force-dynamic";

/**
 * GET /api/settings/browse?dir=<path>&kind=folder|docx - one folder's contents,
 * for the Browse... button in Settings > Storage & folders.
 *   &exact   open that folder or say why not; without it the nearest folder
 *            that exists is opened (where the setting points, on first open)
 *   &places  also list the shortcuts and drives - asked for once, on open,
 *            because probing drives can take a moment
 *
 * Added 2026-11-22. Their words: "maybe also give option to select the path,
 * copy and past the path, selecting the path by navigativing you know would be
 * easy". A browser never tells a page the full path of a folder it picked, so
 * in a browser the app shows its own folder browser over this route. The
 * desktop window uses the system's picker instead (desktop/src/preload.cjs).
 *
 * It reads names only - no file contents, nothing written - and like every
 * route it sits behind the loopback guard in middleware.ts. The path that comes
 * back from the picker is checked by PUT /api/settings/paths before it is
 * saved, the same as a typed one. In Docker it lists the container's own
 * folders, which are the ones a backup there can be written to anyway.
 */

type Entry = { name: string; path: string; type: "dir" | "file" };
type Place = { label: string; path: string };

const MAX_ENTRIES = 1000;

/** Names nobody means to pick: dot-folders, and Windows' own system folders. */
const SKIP = /^(\.|\$|~\$)|^(System Volume Information|Config\.Msi|Recovery|PerfLogs|pagefile\.sys|hiberfil\.sys|swapfile\.sys|DumpStack\.log.*|node_modules)$/i;

/** Windows drive roots that answer, each given a moment - a lost network drive must not hang the list. */
async function drives(): Promise<Place[]> {
  if (process.platform !== "win32") return [{ label: "/", path: "/" }];
  const letters = "CDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  const found = await Promise.all(
    letters.map((l) =>
      Promise.race([
        fs.promises.stat(`${l}:\\`).then(() => l, () => null),
        new Promise<null>((r) => setTimeout(() => r(null), 1500)),
      ]),
    ),
  );
  return found.filter((l): l is string => !!l).map((l) => ({ label: `${l}:`, path: `${l}:\\` }));
}

/*
 * Behind a function on purpose: Next's build traces every fs call it can work
 * out, and given os.homedir() inline it walked the whole home folder at build
 * time and failed on a folder Windows will not list (found 2026-11-22).
 */
function homeDir(): string {
  return os.homedir();
}

async function places(): Promise<Place[]> {
  const home = homeDir();
  const list: Place[] = [{ label: "Home", path: home }];
  for (const name of ["Desktop", "Documents", "Downloads"]) {
    const p = path.join(home, name);
    if (fs.existsSync(p)) list.push({ label: name, path: p });
  }
  list.push({ label: "Data folder", path: DATA_ROOT });
  return [...list, ...(await drives())];
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") === "docx" ? "docx" : "folder";
  const asked = (url.searchParams.get("dir") ?? "").trim().replace(/^["']|["']$/g, "");
  if (asked.length > 1000) return NextResponse.json({ error: "That path is too long." }, { status: 400 });

  // Start where the setting points, walking up to the nearest folder that
  // exists (a backup folder is not created until the first backup).
  let dir = path.resolve(DATA_ROOT, asked || homeDir());
  const withPlaces = url.searchParams.has("places");
  if (!url.searchParams.has("exact")) {
    try {
      if (fs.statSync(dir).isFile()) dir = path.dirname(dir);
    } catch {
      /* missing - walk up below */
    }
    while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  }

  let dirents: fs.Dirent[];
  try {
    dirents = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    const error =
      code === "ENOENT"
        ? "There is no folder there yet."
        : code === "ENOTDIR"
          ? "That is a file, not a folder."
          : code === "EPERM" || code === "EACCES"
            ? "The app is not allowed to open that folder."
            : `That folder cannot be opened: ${(e as Error).message}`;
    return NextResponse.json({ error, code, dir, ...(withPlaces ? { places: await places() } : {}) }, { status: 404 });
  }

  const entries: Entry[] = [];
  for (const d of dirents) {
    if (SKIP.test(d.name)) continue;
    const full = path.join(dir, d.name);
    let isDir = d.isDirectory();
    // A symlink or junction to a folder (OneDrive, a mapped share) is a folder
    // too - if it opens. Windows keeps hidden junctions such as "Application
    // Data" and "Cookies" in every profile that refuse to be listed; they are
    // left out rather than shown as folders that fail when clicked.
    if (d.isSymbolicLink()) {
      try {
        isDir = fs.statSync(full).isDirectory();
        if (isDir) fs.opendirSync(full).closeSync();
      } catch {
        continue;
      }
    }
    if (isDir) entries.push({ name: d.name, path: full, type: "dir" });
    else if (kind === "docx" && d.isFile() && /\.docx$/i.test(d.name)) entries.push({ name: d.name, path: full, type: "file" });
  }
  entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) : a.type === "dir" ? -1 : 1));

  const parent = path.dirname(dir);
  return NextResponse.json({
    dir,
    parent: parent === dir ? null : parent,
    entries: entries.slice(0, MAX_ENTRIES),
    truncated: entries.length > MAX_ENTRIES,
    ...(withPlaces ? { places: await places() } : {}),
  });
}
