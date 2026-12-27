/**
 * The heading a tailored CV's paragraph sits under.
 *
 * `cv:build` rewrites the first real paragraph under this heading. It used to
 * look for "PROFILE" alone - the owner's template - so anyone else's CV, with
 * a "Personal statement" or a "Summary", could never be tailored. These are
 * the names UK CVs actually use. Matching ignores case, a trailing colon and
 * extra spaces; the first heading in the document that matches wins.
 *
 * Shared by the build script and the Setup upload, which warns when a CV has
 * none of them.
 */

export const PROFILE_HEADINGS = [
  "PROFILE",
  "PERSONAL PROFILE",
  "PROFESSIONAL PROFILE",
  "CAREER PROFILE",
  "SUMMARY",
  "PROFESSIONAL SUMMARY",
  "CAREER SUMMARY",
  "PERSONAL SUMMARY",
  "PERSONAL STATEMENT",
  "ABOUT ME",
  "OBJECTIVE",
  "CAREER OBJECTIVE",
] as const;

/** A paragraph under the heading shorter than this is a sub-heading or a blank, not the profile. */
export const PROFILE_MIN_CHARS = 40;

const norm = (t: string) => t.replace(/\s+/g, " ").replace(/[\s:]+$/, "").trim().toUpperCase();

export function isProfileHeading(text: string): boolean {
  return (PROFILE_HEADINGS as readonly string[]).includes(norm(text));
}

/**
 * The profile heading in a CV's text, read line by line, and whether a
 * paragraph long enough to be the profile follows it. For the Setup check -
 * the build itself works on the Word paragraphs.
 */
export function findProfileHeading(text: string): { heading: string; hasParagraph: boolean } | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const i = lines.findIndex(isProfileHeading);
  if (i === -1) return null;
  const hasParagraph = lines.slice(i + 1).some((l) => l.length > PROFILE_MIN_CHARS);
  return { heading: lines[i], hasParagraph };
}
