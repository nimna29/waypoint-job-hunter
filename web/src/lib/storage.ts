import { createHash } from "crypto";
import type { PrismaClient } from "@prisma/client";

/**
 * Where file contents live. Today that is Postgres (`Blob.data`, bytea), chosen
 * on 2026-11-01 so that one pg_dump is a complete backup. Everything that reads
 * or writes file bytes for the vault goes through this interface, so an S3 or
 * MinIO driver can be dropped in later without touching the callers.
 *
 * Blobs are content addressed: the key is the sha256 of the bytes, so the same
 * file stored twice costs one row, and a blob that comes back with a different
 * hash is provably damaged.
 */
export interface BlobStore {
  /** Store bytes and return their sha256. Storing bytes that exist is a no-op. */
  put(bytes: Buffer): Promise<string>;
  /** The bytes, or null if no blob has that hash. */
  get(sha256: string): Promise<Buffer | null>;
  has(sha256: string): Promise<boolean>;
}

export const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

export class PostgresBlobStore implements BlobStore {
  constructor(private readonly db: PrismaClient) {}

  async put(bytes: Buffer): Promise<string> {
    const key = sha256(bytes);
    await this.db.blob.upsert({
      where: { sha256: key },
      create: { sha256: key, size: bytes.length, data: new Uint8Array(bytes) },
      update: {},
    });
    return key;
  }

  async get(key: string): Promise<Buffer | null> {
    const row = await this.db.blob.findUnique({ where: { sha256: key }, select: { data: true } });
    return row ? Buffer.from(row.data) : null;
  }

  async has(key: string): Promise<boolean> {
    return (await this.db.blob.count({ where: { sha256: key } })) > 0;
  }
}

export function blobStore(db: PrismaClient): BlobStore {
  return new PostgresBlobStore(db);
}

/**
 * Text or blob? A file is stored as text only if it survives the round trip
 * exactly - valid UTF-8 and no NUL byte, which Postgres text columns refuse.
 * Anything else (a .docx, a .pdf, a PNG) is a blob. Either way the sha256 is
 * of the exact bytes on disk.
 */
export function asText(bytes: Buffer): string | null {
  if (bytes.includes(0)) return null;
  const text = bytes.toString("utf8");
  return Buffer.from(text, "utf8").equals(bytes) ? text : null;
}

/** The bytes a Doc (or one of its revisions) holds. */
export async function docBytes(
  store: BlobStore,
  d: { kind: string; text: string | null; blobSha: string | null },
): Promise<Buffer | null> {
  if (d.kind === "text") return d.text === null ? null : Buffer.from(d.text, "utf8");
  return d.blobSha ? store.get(d.blobSha) : null;
}
