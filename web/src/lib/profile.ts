import type { PrismaClient } from "@prisma/client";

/**
 * Who the app belongs to: a name and a one-line headline. Added 2026-11-21 so
 * that no person's name is written into the code - the header shows it, and
 * every CV and cover letter the app builds is named after it
 * ("Jane_Smith_CV_Acme.docx"). Set under Settings > Profile; kept in the
 * database (AppState "profile"), so it travels with a backup.
 *
 * This is the first piece of the settings profile planned for the public app;
 * the rest of a user's profile (the CV evidence, the job-search rules) is still
 * read from the files in profile/.
 */
export type Profile = { name: string; headline: string };

export const PROFILE_KEY = "profile";
export const EMPTY_PROFILE: Profile = { name: "", headline: "" };

type Db = Pick<PrismaClient, "appState">;

export async function getProfile(db: Db): Promise<Profile> {
  try {
    const row = await db.appState.findUnique({ where: { key: PROFILE_KEY } });
    const v = (row?.value ?? {}) as Partial<Profile>;
    return {
      name: typeof v.name === "string" ? v.name : "",
      headline: typeof v.headline === "string" ? v.headline : "",
    };
  } catch {
    return EMPTY_PROFILE;
  }
}

export async function setProfile(db: Db, p: Profile): Promise<Profile> {
  const value = { name: p.name.trim().slice(0, 120), headline: p.headline.trim().slice(0, 160) };
  await db.appState.upsert({ where: { key: PROFILE_KEY }, create: { key: PROFILE_KEY, value }, update: { value } });
  return value;
}

/** "Jane Smith" -> "Jane_Smith"; "" when no name is set. Safe in a file name. */
export function nameStem(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** "Jane_Smith_CV_Acme.docx", or "CV_Acme.docx" with no name set. */
export function documentName(name: string, kind: "CV" | "Cover_Letter", rest: string): string {
  return [nameStem(name), kind, nameStem(rest)].filter(Boolean).join("_") + ".docx";
}
