import path from "path";
import fs from "fs/promises";
import { randomBytes } from "crypto";
import { DATA_ROOT, UPLOAD_ROOT } from "./paths";

/**
 * Uploads live in the REPO (data/uploads/<jobId>/) rather than in the database,
 * so that Claude Code can open a job-description PDF or a pasted screenshot
 * directly from disk when the user asks about it.
 */
/** The data folder (the repo root in a clone) - see lib/paths.ts. Kept under its old name. */
export const REPO_ROOT = DATA_ROOT;
export { UPLOAD_ROOT };

const ALLOWED = new Map<string, string>([
  ["application/pdf", ".pdf"],
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/webp", ".webp"],
  ["image/gif", ".gif"],
  ["image/avif", ".avif"],
  ["text/plain", ".txt"],
  ["text/markdown", ".md"],
  ["application/msword", ".doc"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
]);

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

export function isAllowed(mime: string) {
  return ALLOWED.has(mime);
}

export function extensionFor(mime: string, filename: string) {
  return ALLOWED.get(mime) ?? path.extname(filename) ?? "";
}

/** Strips any path components a browser might send. */
export function safeName(filename: string) {
  return path
    .basename(filename)
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);
}

export async function saveUpload(jobId: string, file: File) {
  const dir = path.resolve(UPLOAD_ROOT, jobId);
  // A job id from an imported backup could be anything - stay in UPLOAD_ROOT.
  if (path.dirname(dir) !== path.resolve(UPLOAD_ROOT)) throw new Error("Bad job id for an upload folder");
  await fs.mkdir(dir, { recursive: true });

  const ext = extensionFor(file.type, file.name);
  const stored = `${Date.now()}-${randomBytes(4).toString("hex")}${ext}`;
  const abs = path.join(dir, stored);

  const buf = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(abs, buf);

  return {
    absolutePath: abs,
    // repo-relative, forward slashes - this is what gets stored and shown to the user
    relativePath: path.relative(REPO_ROOT, abs).split(path.sep).join("/"),
    size: buf.length,
    buffer: buf,
  };
}

/**
 * A deleted job's upload folder. The rows cascade in the database; the files on disk
 * have to be removed here, or its PDFs are left behind for good.
 */
export async function removeUploads(jobId: string): Promise<boolean> {
  const dir = path.resolve(UPLOAD_ROOT, jobId);
  // A job id from an imported backup could be anything - one folder inside UPLOAD_ROOT only.
  if (path.dirname(dir) !== path.resolve(UPLOAD_ROOT)) return false;
  try {
    await fs.rm(dir, { recursive: true, force: true });
    return true;
  } catch (err) {
    // The row is already gone; a leftover folder is not worth failing on.
    console.error(`Deleted job ${jobId} but could not remove ${dir}`, err);
    return false;
  }
}

/** Resolve a stored repo-relative path back to disk, refusing traversal. */
export function resolveStored(relativePath: string) {
  const abs = path.resolve(REPO_ROOT, relativePath);
  // With the separator: "data/uploads-x" must not pass as inside "data/uploads".
  if (!abs.startsWith(path.resolve(UPLOAD_ROOT) + path.sep)) throw new Error("Path outside the upload directory");
  return abs;
}
