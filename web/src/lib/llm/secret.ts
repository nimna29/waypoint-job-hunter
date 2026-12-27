import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import fs from "fs";
import { SECRET_FILE } from "../paths";

/**
 * API keys at rest.
 *
 * A key typed into Settings is stored in the database, and the database is
 * dumped into the backup folder, which a cloud drive may sync off the machine. A
 * plain-text key would therefore sit in their Drive. So the column holds
 * AES-256-GCM ciphertext, and the key that opens it lives in `web/.llm-secret`
 * (gitignored, never in a backup) - or in LLM_SECRET_KEY, which wins.
 *
 * Losing that file costs nothing worse than typing the API keys in again: the
 * Settings page says a stored key "cannot be read" and asks for it.
 */

let cached: Buffer | null = null;

function masterKey(): Buffer {
  if (cached) return cached;
  const fromEnv = process.env.LLM_SECRET_KEY?.trim();
  if (fromEnv) {
    cached = createHash("sha256").update(fromEnv).digest();
    return cached;
  }
  try {
    cached = createHash("sha256").update(fs.readFileSync(SECRET_FILE, "utf8").trim()).digest();
    return cached;
  } catch {
    /* first use - make one */
  }
  const fresh = randomBytes(32).toString("base64");
  // wx: never overwrite a secret another request wrote a moment ago.
  try {
    fs.writeFileSync(SECRET_FILE, fresh + "\n", { encoding: "utf8", flag: "wx", mode: 0o600 });
  } catch {
    /* lost the race - read the winner */
  }
  cached = createHash("sha256").update(fs.readFileSync(SECRET_FILE, "utf8").trim()).digest();
  return cached;
}

/** "v1:<iv>:<tag>:<ciphertext>", all base64. */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

/** The key, or null when it cannot be opened (wrong or missing secret file). */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const [v, iv, tag, data] = stored.split(":");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
