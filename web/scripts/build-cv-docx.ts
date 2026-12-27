/**
 * Build a tailored CV .docx from the v3 CV template.
 *
 *   npm run cv:build -- --recipe ../applications/<slug>/cv-recipe.json
 *   npm run cv:build -- --recipe ... --dry-run       # report only, write nothing
 *   npm run cv:build -- --inspect                    # dump the template's paragraphs
 *
 * A .docx is a zip of XML. Rather than rebuild the document - which would throw
 * away their fonts, spacing, tab stops and page setup - this edits the text inside
 * the existing paragraphs and leaves every formatting instruction alone.
 *
 * Everything is matched by TEXT, never by paragraph index, so the recipe still
 * works after they edit the template. A miss is a hard error: silently skipping
 * an edit would hand them a CV that looks tailored and is not.
 */

import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import AdmZip from "adm-zip";
import { PrismaClient } from "@prisma/client";
import { registerArtifact } from "../src/lib/artifacts";
import { documentName, getProfile } from "../src/lib/profile";
import { cvTemplate } from "../src/lib/paths";
import { PROFILE_HEADINGS, PROFILE_MIN_CHARS, isProfileHeading } from "../src/lib/cv/profile-heading";

/** The user's own Word CV - Settings > Storage & folders (lib/paths.ts). Read when first needed. */
let templatePath: string | null = null;
const TEMPLATE = () => (templatePath ??= cvTemplate());
const DOC = "word/document.xml";

/* -------------------------------------------------------------- recipe */

type SkillGroup = {
  /** The group's current bold heading, e.g. "Full-Stack Development & Architecture" */
  name: string;
  /** Rename the group, e.g. "...& Automation" -> "...& Data Science" */
  rename?: string;
  /** Replaces the parenthetical keyword list. Do NOT include the brackets. */
  keywords?: string;
};

type Recipe = {
  jobId?: string;
  company: string;
  role: string;
  /** The tailored PROFILE paragraph. Max 84 words - enforced below. */
  profile: string;
  /** Rewrite a group's keyword list or name. */
  skillGroups?: SkillGroup[];
  /** Full desired order of the skill groups, by current name. Omitted groups keep their place. */
  order?: string[];
  /** Replace any paragraph whose text starts with `find`. */
  replace?: { find: string; with: string }[];
  /**
   * Shorter versions of long paragraphs - the PUBLICATION entry, a long
   * bullet - that the chat's Build my CV swaps in, in order, when the CV runs
   * over its page limit, BEFORE it cuts a whole section (2026-11-22, queue
   * item 4: "that needs to have long and shorter version depending on the
   * limit"). Each is `replace` ops on the same anchors. This build does not
   * apply them itself; it only checks every anchor exists, so a typo fails
   * here rather than in the middle of a trim. See trimSteps in
   * src/lib/cv/ai-build.ts.
   */
  shortForms?: { label: string; replace: { find: string; with: string }[] }[];
  /**
   * Rewrite the title and/or the right-aligned date of an existing header
   * ("Example University <tab> Sep 2025 - Aug 2026"). Use this rather than
   * `replace` on those lines: `replace` collapses the runs and takes the tab
   * with them, which drops the date out of the right margin.
   */
  header?: { find: string; title?: string; date?: string }[];
  /** Delete any paragraph whose text starts with one of these. */
  remove?: string[];
  /**
   * Delete whole skills groups by their current bold name - the heading, its
   * bullets and the spacer under them, as one block. Added 2026-10-01 for the
   * Other-jobs CV, which keeps three of the six groups. Removing a group's
   * paragraphs one by one with `remove` leaves its blank spacer behind, and a
   * one-page CV cannot afford a stack of orphan blank lines.
   */
  removeGroups?: string[];
  /**
   * Delete whole SECTIONS - "PUBLICATION", "CERTIFICATION" - by the text of
   * their heading: the blue-ruled heading table and everything up to the next
   * section heading, or to the end of the document. `remove` refuses headings
   * because they are tables; this cuts at table boundaries, never inside one.
   */
  removeSections?: string[];
  /**
   * Page limit for this CV. Defaults to 2; the Other-jobs CV is held to 1.
   * "template" means no longer than the template itself - the app's built-in
   * base recipe uses it, because a new user's CV may run to any length and
   * only its profile paragraph changes. 2 when Word cannot measure.
   */
  maxPages?: number | "template";
  /**
   * Drop links from the contact line by their visible text - "LinkedIn",
   * "your-site.com" - together with the "|" separator that went with
   * each. Added 2026-10-01: the Other-jobs CV carries no LinkedIn or website,
   * at their request. The email keeps its hyperlink.
   *
   * A label that is not a link is matched as plain text instead, across run
   * boundaries - "+44 7700 900123", which the template splits over three runs.
   * Added 2026-10-17, for an employer whose uploads are not anonymised - asked for the
   * phone number to come off that CV.
   */
  contactDrop?: string[];
  /** Duplicate the paragraph matching `after` and give the copy new text. */
  cloneAfter?: { after: string; text: string }[];
  /**
   * Insert a half-line of breathing room after the paragraph matching each
   * string - a 5pt empty paragraph, which is what the user added by hand under
   * every skills heading on 2026-08-31. A full blank line costs a whole line
   * of a two-page budget; this costs a quarter of one.
   */
  spacerAfter?: string[];
  /**
   * Insert a sized empty paragraph BEFORE a section heading. The headings are
   * single-cell tables, so the insert point is the start of the table, not the
   * paragraph inside it.
   */
  spacerBefore?: { before: string; halfPoints: number }[];
  /**
   * Shrink the empty separator that FOLLOWS the paragraph matching `after`,
   * in half-points. The 2026-08-31 scheme: `16` (8pt) before a section
   * heading, `10` (5pt) between two entries inside a section. The template
   * leaves them at the body size, where each costs a whole line.
   */
  tightenAfter?: { after: string; halfPoints: number }[];
  /**
   * Embolden terms for the human reader, scoped to one paragraph each.
   *
   * `in` is the start of the paragraph to work on, so "Python" can be bold in
   * the PROFILE without also going bold in nine skills bullets. Every term must
   * be found or the build fails, the same as a missing `replace` anchor.
   *
   * Bold is invisible to an ATS parser - it reads the text stream, not the run
   * properties - so this never moves the score. It is purely for the seven
   * seconds a recruiter spends scanning, and bold glyphs are wider, so a term
   * added to a bullet that already fills its last line can cost a line.
   */
  bold?: { in: string; terms: string[] }[];
  /**
   * Add a whole experience entry - the "Title, Employer <tab> Dates" header
   * plus its prose paragraph - modelled on the entry named by `after`.
   */
  addExperience?: { after: string; title: string; date: string; body: string }[];
  /** Output filename. Defaults to <Your_Name>_CV_<Company>.docx (Settings > Profile). */
  out?: string;
};

/* ------------------------------------------------------------ xml utils */

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Undo the entity escaping so recipe matching compares human text. */
const unesc = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

/**
 * The visible text of one paragraph.
 *
 * The element name must be followed by whitespace or the closing bracket:
 * a bare `<w:t[^>]*>` also matches `<w:tabs>` and `<w:tab .../>`, which drags
 * a paragraph's tab-stop definitions into its "text".
 */
function textOf(p: string): string {
  const parts = [...p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => unesc(m[1]));
  return parts.join("").replace(/\s+/g, " ").trim();
}

/**
 * Byte ranges of every table in the document.
 *
 * The section headings (EDUCATION, CERTIFICATION, and the rest) are not plain
 * paragraphs: each is a single-cell table whose borders draw the blue rules
 * above and below the title. `splitParagraphs` happily returns the `<w:p>`
 * INSIDE such a table, and its offset points into the middle of the `<w:tbl>`
 * element. Slicing the document there tears the table open and leaves its
 * opening tags wrapped around whatever ends up next - which is exactly how the
 * CERTIFICATION rule once ended up drawn around the DevOps heading.
 *
 * Anything that cuts the document rather than rewriting one paragraph must map
 * a paragraph offset back to its enclosing table first.
 */
function tableRanges(xml: string) {
  return [...xml.matchAll(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/g)].map((m) => ({
    start: m.index!,
    end: m.index! + m[0].length,
  }));
}

/** The safe cut point for a paragraph: the table around it, if there is one. */
function blockStart(xml: string, paraStart: number) {
  const tbl = tableRanges(xml).find((r) => paraStart >= r.start && paraStart < r.end);
  return tbl ? tbl.start : paraStart;
}

/**
 * Give a paragraph Word's "keep with next".
 *
 * CT_PPr is an ordered sequence and Word rejects a file whose properties are
 * out of order ("Word found unreadable content"): pStyle comes first and
 * keepNext straight after it, before everything else.
 */
function withKeepNext(p: string): string {
  if (/<w:keepNext\/>/.test(p)) return p;
  const selfClosing = p.match(/^<w:p((?:\s[^>]*)?)\/>$/);
  if (selfClosing) return `<w:p${selfClosing[1]}><w:pPr><w:keepNext/></w:pPr></w:p>`;
  if (!p.includes("<w:pPr>")) return p.replace(/^(<w:p(?:\s[^>]*)?>)/, "$1<w:pPr><w:keepNext/></w:pPr>");
  if (/<w:pPr><w:pStyle [^>]*\/>/.test(p)) return p.replace(/(<w:pPr><w:pStyle [^>]*\/>)/, "$1<w:keepNext/>");
  return p.replace("<w:pPr>", "<w:pPr><w:keepNext/>");
}

/**
 * One layout for every skills group heading.
 *
 * The template's five group headings were typed at different times and carry
 * different paragraph properties: two at 1.5 line spacing (`w:line="360"`),
 * three at 1.15, and some with a 36-twip left indent. Rendered, the Soft
 * Skills and AI groups sat visibly looser and further right than the rest -
 * Spotted on a built CV, 2026-09-30. Normalise them all
 * to the majority form: 1.15 spacing, no indent.
 */
function normaliseGroupHeading(p: string): string {
  const pPr = p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0];
  if (!pPr) return withKeepNext(p.replace(/^(<w:p(?:\s[^>]*)?>)/, '$1<w:pPr><w:spacing w:line="276" w:lineRule="auto"/></w:pPr>'));
  let q = pPr.replace(/<w:ind w:left="36"\/>/, "");
  if (/<w:spacing [^>]*\/>/.test(q)) {
    q = q.replace(/<w:spacing [^>]*\/>/, '<w:spacing w:line="276" w:lineRule="auto"/>');
  } else {
    // spacing sits after tabs and before ind / jc / rPr in the sequence.
    const at = q.search(/<w:ind |<w:jc |<w:rPr>|<\/w:pPr>/);
    q = q.slice(0, at) + '<w:spacing w:line="276" w:lineRule="auto"/>' + q.slice(at);
  }
  return withKeepNext(p.replace(pPr, q));
}

/** Split the document body into paragraphs, keeping everything between them. */
function splitParagraphs(xml: string) {
  const out: { xml: string; start: number; end: number }[] = [];
  /* The self-closing form MUST be tried first. With the open form first,
     `(?:\s[^>]*)?` happily eats the "/" of `<w:p w14:paraId="..."/>`, so the
     empty paragraph the template keeps before the EDUCATION table was read as
     an opening tag running on to the next `</w:p>` - the one INSIDE that table.
     Anything that rewrote that "paragraph" would have torn the table open.
     Found 2026-09-30, when EDUCATION alone failed to get keep-with-next. */
  const re = /<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push({ xml: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}

/**
 * Replace a paragraph's whole text, keeping the first run's formatting and
 * dropping the rest. Word stores one sentence across many runs when it has
 * tracked who typed what, so collapsing them is what makes the result clean.
 */
function setParagraphText(p: string, text: string): string {
  const runRe = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;
  const runs = p.match(runRe);
  if (!runs || runs.length === 0) return p;

  const first = runs[0];
  const rPr = first.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
  const newRun = `<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;

  // Keep anything that is not a run (bookmarks, pPr, proofErr) exactly as it was.
  let replaced = false;
  return p.replace(runRe, () => {
    if (replaced) return "";
    replaced = true;
    return newRun;
  });
}

/**
 * Replace only the text of the LAST run - used for "Group (keywords)" headings.
 *
 * Most groups carry a separate space-only run between the bold name and the
 * bracket, but not all of them do: "Databases & Cloud" keeps its space at the
 * front of the keyword run itself. Writing the new text blind therefore
 * produces "Databases & Cloud(SQL, …", so the separator is restored whenever
 * the preceding runs do not already end in whitespace.
 */
function setLastRunText(p: string, text: string): string {
  const runRe = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;
  const runs = [...p.matchAll(runRe)];
  if (runs.length === 0) return p;
  const last = runs[runs.length - 1];

  const before = runs
    .slice(0, -1)
    .map((r) => [...r[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join(""))
    .join("");
  if (before && !/\s$/.test(before)) text = ` ${text}`;
  const rPr = last[0].match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
  const rebuilt = `<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
  return p.slice(0, last.index!) + rebuilt + p.slice(last.index! + last[0].length);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Set the font size of an EMPTY separator paragraph, in half-points.
 *
 * The template's blank separators carry no explicit size, so each one costs a
 * full 11pt line. The user shrank them by hand on 2026-08-31 - 8pt before a
 * section heading, 5pt between entries - and that is what bought the room they
 * then asked to fill. An empty paragraph is invisible either way; only its
 * height changes, so this is the one kind of white-space edit that is not
 * padding.
 */
function setEmptySize(p: string, halfPoints: number): string {
  const sz = `<w:sz w:val="${halfPoints}"/><w:szCs w:val="${halfPoints}"/>`;

  const pPr = p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/);
  if (!pPr) {
    // No properties at all: give it some, straight after the opening tag.
    return p.replace(/^(<w:p(?:\s[^>]*)?>)/, `$1<w:pPr><w:rPr>${sz}</w:rPr></w:pPr>`);
  }

  let block = pPr[0];
  if (/<w:rPr>/.test(block)) {
    block = block.replace(/<w:rPr>([\s\S]*?)<\/w:rPr>/, (_m, inner: string) => {
      const cleaned = inner.replace(/<w:sz[^>]*\/>|<w:szCs[^>]*\/>/g, "");
      return `<w:rPr>${cleaned}${sz}</w:rPr>`;
    });
  } else {
    // w:rPr is the last child of w:pPr in the schema, so append it.
    block = block.replace(/<\/w:pPr>$/, `<w:rPr>${sz}</w:rPr></w:pPr>`);
  }
  return p.slice(0, pPr.index!) + block + p.slice(pPr.index! + pPr[0].length);
}

/**
 * Make `terms` bold inside one paragraph, without disturbing anything else.
 *
 * Works run by run rather than rebuilding the paragraph, because a skills
 * heading is a bold name run followed by a plain keyword run and flattening it
 * would lose that. A run containing a term is split into up to three runs -
 * before, the term, after - each keeping the original run properties, with
 * <w:b/> added to the middle one. A run that is already bold is left alone.
 */
function emboldenRuns(p: string, terms: string[]): { xml: string; hit: Set<string> } {
  const hit = new Set<string>();
  const rx = new RegExp(terms.map(escapeRe).join("|"), "g");
  const runRe = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;

  const xml = p.replace(runRe, (run) => {
    const tm = run.match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/);
    if (!tm) return run;
    const rPr = run.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0];
    if (rPr && /<w:b\/>|<w:b\s/.test(rPr)) return run; // already bold

    const text = unesc(tm[1]);
    rx.lastIndex = 0;
    if (!rx.test(text)) return run;

    const mk = (t: string, bold: boolean) => {
      if (!t) return "";
      const pr = bold
        ? rPr
          ? rPr.replace("<w:rPr>", "<w:rPr><w:b/><w:bCs/>")
          : "<w:rPr><w:b/><w:bCs/></w:rPr>"
        : (rPr ?? "");
      return `<w:r>${pr}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
    };

    let out = "";
    let last = 0;
    rx.lastIndex = 0;
    for (let m = rx.exec(text); m; m = rx.exec(text)) {
      hit.add(m[0]);
      out += mk(text.slice(last, m.index), false) + mk(m[0], true);
      last = m.index + m[0].length;
    }
    return out + mk(text.slice(last), false);
  });

  return { xml, hit };
}

/** Replace the text of the first BOLD run - the group name in a skills heading. */
function setBoldRunText(p: string, text: string): string {
  const runRe = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;
  for (const m of p.matchAll(runRe)) {
    if (!/<w:b\/>|<w:b\s/.test(m[0])) continue;
    const rPr = m[0].match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
    const rebuilt = `<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
    return p.slice(0, m.index!) + rebuilt + p.slice(m.index! + m[0].length);
  }
  return p;
}

/**
 * Read a header paragraph back apart: the first run carries the title, the
 * rest carry the tab and the date. Used so a recipe can change one without
 * having to restate the other.
 */
function headerParts(p: string): { title: string; date: string } | null {
  const runs = [...p.matchAll(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)];
  if (runs.length < 2) return null;
  const textOfRun = (r: string) =>
    [...r.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => unesc(m[1])).join("");
  return {
    title: textOfRun(runs[0][0]).trim(),
    date: runs
      .slice(1)
      .map((r) => textOfRun(r[0]))
      .join("")
      .replace(/\s+/g, " ")
      .trim(),
  };
}

/**
 * Rebuild a job-header paragraph ("Title, Employer  <tab>  Dates").
 *
 * These are not plain text: the date is pushed to the right margin by a tab
 * inside the second run, and Word has split the date itself across four more
 * runs. Collapsing them all the way down like an ordinary paragraph would drop
 * the tab and leave the date sitting inline after the employer name, so the
 * title and the date are set separately and the leftovers are dropped.
 */
function setHeaderRuns(p: string, title: string, date: string): string {
  const runRe = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;
  const runs = [...p.matchAll(runRe)];
  if (runs.length < 2) return setParagraphText(p, `${title} ${date}`);

  const firstPr = runs[0][0].match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
  const datePr = "";
  const rebuilt =
    `<w:r>${firstPr}<w:t xml:space="preserve">${esc(title)} </w:t></w:r>` +
    `<w:r>${datePr}<w:tab/><w:t xml:space="preserve"> ${esc(date)}</w:t></w:r>`;

  const start = runs[0].index!;
  const end = runs[runs.length - 1].index! + runs[runs.length - 1][0].length;
  return p.slice(0, start) + rebuilt + p.slice(end);
}

/**
 * Ask Word how many pages the finished file actually runs to.
 *
 * The CV has a hard two-page limit. Estimating from word counts does not work -
 * the untouched v3 template is 899 words and already spills onto a third page,
 * while the tailored build sits at 897 words on two - so the only trustworthy
 * answer comes from the renderer. Returns null when Word is not available,
 * which is a reason to warn, not to fail.
 */
function measurePages(file: string): { pages: number; words: number; fill: number } | null {
  const script = path.resolve(__dirname, "page-count.ps1");
  const res = spawnSync(
    "powershell",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Path", file],
    { encoding: "utf-8", timeout: 120_000 },
  );
  const out = `${res.stdout ?? ""}`;
  const m = out.match(/pages=(\d+)\s+words=(\d+)\s+fill=(-?\d+)/);
  if (!m) return null;
  return { pages: Number(m[1]), words: Number(m[2]), fill: Number(m[3]) };
}

/** Strip the revision ids from a cloned paragraph - Word rejects duplicates. */
const freshIds = (p: string) =>
  p.replace(/\sw14:paraId="[^"]*"/, "").replace(/\sw14:textId="[^"]*"/, "");

/* ------------------------------------------------------------- the build */

type Change = { what: string; detail: string };

function build(recipe: Recipe, opts: { fixDashes: boolean }) {
  if (!fs.existsSync(TEMPLATE())) {
    throw new Error(`Template not found: ${TEMPLATE()}`);
  }
  const zip = new AdmZip(TEMPLATE());
  const entry = zip.getEntry(DOC);
  if (!entry) throw new Error(`${DOC} missing from the template - is it really a .docx?`);

  let xml = zip.readAsText(entry);
  const changes: Change[] = [];

  /** Rebuild the document from a paragraph list, preserving the body wrapper. */
  const paragraphsNow = () => splitParagraphs(xml);

  const findIndex = (pred: (t: string, p: string) => boolean, label: string) => {
    const paras = paragraphsNow();
    const i = paras.findIndex((p) => pred(textOf(p.xml), p.xml));
    if (i === -1) throw new Error(`Could not find ${label} in the template.`);
    return i;
  };

  const rewrite = (index: number, newXml: string) => {
    const paras = paragraphsNow();
    const target = paras[index];
    xml = xml.slice(0, target.start) + newXml + xml.slice(target.end);
  };

  /* --- 1. the PROFILE paragraph ------------------------------------- */

  const words = recipe.profile.trim().split(/\s+/).filter(Boolean).length;
  if (words > 84) {
    throw new Error(`PROFILE is ${words} words. The v3 template caps it at 84.`);
  }

  const profileHeading = findIndex(
    (t) => isProfileHeading(t),
    `a profile heading (${PROFILE_HEADINGS.map((h) => `"${h}"`).join(", ")})`,
  );
  const paras = paragraphsNow();
  let profileIdx = -1;
  for (let i = profileHeading + 1; i < paras.length; i++) {
    if (textOf(paras[i].xml).length > PROFILE_MIN_CHARS) {
      profileIdx = i;
      break;
    }
  }
  if (profileIdx === -1) throw new Error("Found the PROFILE heading but no paragraph under it.");
  rewrite(profileIdx, setParagraphText(paras[profileIdx].xml, recipe.profile.trim()));
  changes.push({ what: "PROFILE", detail: `rewritten, ${words} words` });

  /* --- 2. skill group names and keyword lists ------------------------ */

  /**
   * The bounds of the skills section, recomputed on demand because earlier
   * edits shift every index.
   *
   * Scoping matters: "BSc (Hons) Computer Security - Second Class Honours
   * (Upper Division)" is also a bold paragraph ending in brackets, so any
   * rule based on shape alone picks up the education block as a skill group.
   */
  const skillBounds = () => {
    const all = paragraphsNow();
    const from = all.findIndex((p) => /^SOFT AND TECHNICAL SKILLS$/i.test(textOf(p.xml)));
    if (from === -1) throw new Error("Could not find the SOFT AND TECHNICAL SKILLS heading.");
    let to = all.findIndex((p) => textOf(p.xml).toUpperCase() === "CERTIFICATION");
    /* CERTIFICATION may have been cut by `removeSections`. The skills then run
       to the next section heading, or to the end of the document. On the
       untouched template that next heading IS CERTIFICATION, so this is the
       same answer it always gave. */
    if (to === -1) {
      const tables = tableRanges(xml);
      to = all.findIndex(
        (p, i) => i > from && tables.some((r) => p.start >= r.start && p.start < r.end),
      );
      if (to === -1) to = all.length;
    }
    return { from, to, all };
  };

  /**
   * Inside that section a group heading is simply the paragraph with a bold
   * run - the bullets under it are never bold. Reading the name off the bold
   * run itself also avoids parsing the bracketed keyword list, which can
   * contain its own brackets ("JavaScript (ES6)").
   */
  const groupName = (p: string): string | null => {
    for (const m of p.matchAll(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)) {
      if (/<w:b\/>|<w:b\s/.test(m[0])) {
        const t = [...m[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
          .map((x) => unesc(x[1]))
          .join("")
          .trim();
        return t || null;
      }
    }
    return null;
  };

  const findGroup = (name: string) => {
    const { from, to, all } = skillBounds();
    for (let i = from; i < to; i++) if (groupName(all[i].xml) === name) return i;
    const present = [];
    for (let i = from; i < to; i++) {
      const n = groupName(all[i].xml);
      if (n) present.push(n);
    }
    throw new Error(`No skill group "${name}". Present: ${present.join(" | ")}`);
  };

  for (const g of recipe.skillGroups ?? []) {
    const i = findGroup(g.name);
    let p = paragraphsNow()[i].xml;
    if (g.rename) {
      p = setBoldRunText(p, g.rename);
      changes.push({ what: "Skill group renamed", detail: `${g.name} -> ${g.rename}` });
    }
    if (g.keywords) {
      p = setLastRunText(p, `(${g.keywords})`);
      changes.push({ what: "Keywords", detail: `${g.rename ?? g.name}` });
    }
    rewrite(i, p);
  }

  /* --- 3. reorder the skill groups ----------------------------------- */

  if (recipe.order?.length) {
    const { from, to: certIdx, all } = skillBounds();

    const headings: { idx: number; name: string }[] = [];
    for (let i = from; i < certIdx; i++) {
      const n = groupName(all[i].xml);
      if (n) headings.push({ idx: i, name: n });
    }
    if (headings.length < 2) throw new Error("Fewer than two skill groups found - cannot reorder.");

    /* A block is a heading plus everything up to the next heading. Offsets are
       resolved through blockStart() so the region can never be cut inside the
       CERTIFICATION heading's table - see tableRanges() above. */
    const regionEnd = blockStart(xml, all[certIdx].start);
    const blocks = headings.map((h, n) => ({
      name: h.name,
      from: all[h.idx].start,
      to: n + 1 < headings.length ? all[headings[n + 1].idx].start : regionEnd,
    }));

    // `order` may name a group by its ORIGINAL name even though step 2 has
    // already renamed it, which is the obvious way to write the recipe and
    // would otherwise fail. Resolve old names to new ones first.
    const alias = new Map<string, string>();
    for (const g of recipe.skillGroups ?? []) if (g.rename) alias.set(g.name, g.rename);
    recipe.order = recipe.order.map((n) => alias.get(n) ?? n);

    const unknown = recipe.order.filter((n) => !blocks.some((b) => b.name === n));
    if (unknown.length) {
      throw new Error(
        `order names no such group: ${unknown.join(", ")}\nGroups present: ${blocks
          .map((b) => b.name)
          .join(" | ")}`,
      );
    }

    const ordered = [
      ...recipe.order.map((n) => blocks.find((b) => b.name === n)!),
      ...blocks.filter((b) => !recipe.order!.includes(b.name)),
    ];

    const regionStart = blocks[0].from;
    const body = ordered.map((b) => xml.slice(b.from, b.to)).join("");

    // The reorder must move text around, never gain or lose any of it.
    const before = xml.slice(regionStart, regionEnd);
    if (body.length !== before.length) {
      throw new Error(
        `Reorder would change the document length by ${body.length - before.length} bytes. ` +
          "The skill blocks do not tile the region exactly - refusing to write a torn document.",
      );
    }
    xml = xml.slice(0, regionStart) + body + xml.slice(regionEnd);
    changes.push({ what: "Skill order", detail: ordered.map((b) => b.name).join(" > ") });
  }

  /* --- 3b. drop whole skill groups ----------------------------------- */

  for (const name of recipe.removeGroups ?? []) {
    const alias = (recipe.skillGroups ?? []).find((g) => g.name === name)?.rename ?? name;
    const i = findGroup(alias);
    const { from, to, all } = skillBounds();
    if (i <= from) throw new Error(`"${name}" is not inside the skills section.`);
    let next = to;
    for (let k = i + 1; k < to; k++) {
      if (groupName(all[k].xml)) {
        next = k;
        break;
      }
    }
    /* The block ends where the next group starts, or at the next section
       heading - resolved through blockStart so the cut never lands inside
       that heading's table. */
    const end = next < all.length ? blockStart(xml, all[next].start) : all[to - 1].end;
    xml = xml.slice(0, all[i].start) + xml.slice(end);
    changes.push({ what: "Skill group removed", detail: alias });
  }

  /* --- 4. targeted text replacements --------------------------------- */

  // A short form's anchor is either one this recipe already replaces, or a
  // paragraph in the template as it stands now (see shortForms on Recipe).
  for (const sf of recipe.shortForms ?? []) {
    for (const r of sf.replace) {
      const replaced = (recipe.replace ?? []).some((x) => x.find === r.find);
      if (!replaced) findIndex((t) => t.startsWith(r.find), `the short form "${sf.label}": a paragraph starting "${r.find}"`);
    }
  }

  for (const r of recipe.replace ?? []) {
    const i = findIndex((t) => t.startsWith(r.find), `a paragraph starting "${r.find}"`);
    rewrite(i, setParagraphText(paragraphsNow()[i].xml, r.with));
    changes.push({ what: "Replaced", detail: `${r.find.slice(0, 55)}…` });
  }

  /* --- 4a. header titles and dates ------------------------------------ */

  for (const h of recipe.header ?? []) {
    const i = findIndex((t) => t.startsWith(h.find), `the header "${h.find}"`);
    const p = paragraphsNow()[i].xml;
    const parts = headerParts(p);
    if (!parts) throw new Error(`"${h.find}" is not a title/date header paragraph.`);
    const title = h.title ?? parts.title;
    const date = h.date ?? parts.date;
    rewrite(i, setHeaderRuns(p, title, date));
    changes.push({ what: "Header", detail: `${title} - ${date}` });
  }

  /* --- 4b. whole experience entries ---------------------------------- */

  for (const e of recipe.addExperience ?? []) {
    const hIdx = findIndex((t) => t.startsWith(e.after), `the experience entry "${e.after}"`);
    const all = paragraphsNow();
    const header = all[hIdx];
    const body = all[hIdx + 1];
    if (!body) throw new Error(`"${e.after}" has no paragraph under it to model the body on.`);

    const newHeader = freshIds(setHeaderRuns(header.xml, e.title, e.date));
    const newBody = freshIds(setParagraphText(body.xml, e.body));

    /*
     * Entries in the template are separated by an empty paragraph - that gap is
     * the only thing keeping one job's prose off the next job's title. Inserting
     * just the header and body ran the new entry straight into the one below it,
     * and the user had to close the gap by hand on every CV that used this. Clone
     * the separator that already follows the anchor entry so the spacing matches
     * the rest of the section exactly.
     */
    const separator = all[hIdx + 2];
    const spacer =
      separator && textOf(separator.xml) === "" ? freshIds(separator.xml) : "";
    if (!spacer) {
      console.warn(
        `\x1b[33mNo blank separator found after "${e.after}" - check the spacing above "${e.title}".\x1b[0m`,
      );
    }

    xml = xml.slice(0, body.end) + spacer + newHeader + newBody + xml.slice(body.end);
    changes.push({ what: "Experience added", detail: `${e.title} (${e.date})` });
  }

  /* --- 5. clone a paragraph (new bullets, new headings) --------------- */

  for (const c of recipe.cloneAfter ?? []) {
    const i = findIndex((t) => t.startsWith(c.after), `a paragraph starting "${c.after}"`);
    const src = paragraphsNow()[i];
    // Duplicate paraIds would make Word complain about the document.
    const copy = freshIds(setParagraphText(src.xml, c.text));
    xml = xml.slice(0, src.end) + copy + xml.slice(src.end);
    changes.push({ what: "Added", detail: `${c.text.slice(0, 55)}…` });
  }

  /* --- 6. deletions --------------------------------------------------- */

  for (const prefix of recipe.remove ?? []) {
    const i = findIndex((t) => t.startsWith(prefix), `a paragraph starting "${prefix}"`);
    const target = paragraphsNow()[i];
    xml = xml.slice(0, target.start) + xml.slice(target.end);
    changes.push({ what: "Removed", detail: prefix.slice(0, 55) });
  }

  /* --- 6-bis. whole sections ---------------------------------------- */

  for (const heading of recipe.removeSections ?? []) {
    const list = paragraphsNow();
    const tables = tableRanges(xml);
    const inTable = (p: { start: number }) => tables.find((r) => p.start >= r.start && p.start < r.end);
    const i = list.findIndex((p) => inTable(p) && textOf(p.xml).toUpperCase() === heading.toUpperCase());
    if (i === -1) throw new Error(`removeSections: no section heading "${heading}".`);
    const own = inTable(list[i])!;
    const nextTable = tables.find((r) => r.start >= own.end);
    /* To the next heading table, or else to the body's closing section
       properties - never past them, or the page setup goes with it. */
    const end = nextTable ? nextTable.start : xml.lastIndexOf("<w:sectPr");
    if (end <= own.start) throw new Error(`removeSections: could not bound "${heading}".`);
    xml = xml.slice(0, own.start) + xml.slice(end);
    changes.push({ what: "Section removed", detail: heading });
  }

  /* --- 6-ter. links off the contact line ------------------------------ */

  if (recipe.contactDrop?.length) {
    const p = paragraphsNow().find((q) => q.xml.includes('<w:pStyle w:val="Contact"/>'));
    if (!p) throw new Error("contactDrop: no Contact-style paragraph in the template.");
    let para = p.xml;
    for (const label of recipe.contactDrop) {
      const linkRe = /<w:hyperlink\b[^>]*>[\s\S]*?<\/w:hyperlink>/g;
      const links = [...para.matchAll(linkRe)];
      const hit = links.find((m) => textOf(m[0]).trim() === label);
      if (hit) {
        para = para.slice(0, hit.index!) + para.slice(hit.index! + hit[0].length);
        changes.push({ what: "Contact", detail: `dropped ${label}` });
        continue;
      }
      /* Plain text, possibly split over several runs. Join the text of every
         <w:t> outside a hyperlink, find the label, swallow the "|" separator
         after it, and cut that span back out of each run it touches. */
      const inLink = (at: number) => links.some((m) => at >= m.index! && at < m.index! + m[0].length);
      const segs = [...para.matchAll(/(<w:t(?:\s[^>]*)?>)([^<]*)<\/w:t>/g)]
        .filter((m) => !inLink(m.index!))
        .map((m) => ({ at: m.index! + m[1].length, text: m[2] }));
      let joined = "";
      const offs = segs.map((s) => ((joined += s.text), joined.length - s.text.length));
      const from = joined.indexOf(label);
      if (from === -1) throw new Error(`contactDrop: no link or text "${label}" on the contact line.`);
      const to = from + label.length + (joined.slice(from + label.length).match(/^\s*\| ?/)?.[0].length ?? 0);
      for (let k = segs.length - 1; k >= 0; k--) {
        const a = Math.max(from, offs[k]);
        const b = Math.min(to, offs[k] + segs[k].text.length);
        if (a >= b) continue;
        const kept = segs[k].text.slice(0, a - offs[k]) + segs[k].text.slice(b - offs[k]);
        para = para.slice(0, segs[k].at) + kept + para.slice(segs[k].at + segs[k].text.length);
      }
      para = para.replace(/<w:t>(?=[^<]*\s<\/w:t>|\s)/g, '<w:t xml:space="preserve">');
      changes.push({ what: "Contact", detail: `dropped ${label}` });
    }
    /* What is left behind is a run of bare "|" separators. Keep one between
       two items, none at the end of the line. */
    const sepRe = /<w:r(?:\s[^>]*)?>(?:(?!<\/w:r>)[\s\S])*?<w:t(?:\s[^>]*)?>[\s|]*<\/w:t><\/w:r>/g;
    let prevSep = false;
    para = para.replace(/(<w:hyperlink\b[\s\S]*?<\/w:hyperlink>)|(<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>)/g, (m, link) => {
      const isSep = !link && new RegExp(`^${sepRe.source}$`).test(m) && m.includes("|");
      if (isSep && prevSep) return "";
      prevSep = isSep;
      return m;
    });
    para = para.replace(new RegExp(`(?:${sepRe.source})+(?=(?:<w:proofErr[^>]*/>|<w:bookmarkEnd[^>]*/>)*</w:p>$)`), "");
    xml = xml.slice(0, p.start) + para + xml.slice(p.end);
  }

  /* Layout runs AFTER the deletions on purpose: `tightenAfter` shrinks the
     paragraph following its anchor, and before the removes that neighbour is
     often a bullet that is about to be deleted rather than the separator. */

  /* --- 6a1. breathing room under a heading ----------------------------- */

  /* A hand edit, 2026-08-31: a 5pt empty paragraph under each skills
     heading so the group name is not welded to its first bullet. Kept at 5pt
     rather than a full blank line because a two-page CV cannot spend five
     whole lines on white space. */
  const SPACER =
    '<w:p><w:pPr><w:spacing w:line="276" w:lineRule="auto"/><w:ind w:left="36"/>' +
    '<w:rPr><w:sz w:val="10"/><w:szCs w:val="10"/></w:rPr></w:pPr></w:p>';

  for (const after of recipe.spacerAfter ?? []) {
    const i = findIndex((t) => t.startsWith(after), `a paragraph starting "${after}"`);
    const src = paragraphsNow()[i];
    xml = xml.slice(0, src.end) + SPACER + xml.slice(src.end);
    changes.push({ what: "Spacer", detail: `under ${after.slice(0, 48)}…` });
  }

  /* --- 6a2. breathing room ABOVE a section heading -------------------- */

  const sizedSpacer = (half: number) =>
    `<w:p><w:pPr><w:spacing w:line="276" w:lineRule="auto"/>` +
    `<w:rPr><w:sz w:val="${half}"/><w:szCs w:val="${half}"/></w:rPr></w:pPr></w:p>`;

  for (const s of recipe.spacerBefore ?? []) {
    const i = findIndex((t) => t.startsWith(s.before), `a paragraph starting "${s.before}"`);
    const src = paragraphsNow()[i];
    /* A section heading is a single-cell table drawing the blue rules, so the
       spacer has to go before the whole table - inserting at the paragraph
       offset would drop it inside the cell. */
    const at = blockStart(xml, src.start);
    xml = xml.slice(0, at) + sizedSpacer(s.halfPoints) + xml.slice(at);
    changes.push({ what: "Spacer", detail: `${s.halfPoints / 2}pt above ${s.before.slice(0, 40)}` });
  }

  /* --- 6a3. shrink the blank separators -------------------------------- */

  for (const t of recipe.tightenAfter ?? []) {
    const i = findIndex((x) => x.startsWith(t.after), `a paragraph starting "${t.after}"`);
    const list = paragraphsNow();
    const next = list[i + 1];
    if (!next || textOf(next.xml).trim() !== "") {
      throw new Error(
        `tightenAfter: the paragraph after "${t.after.slice(0, 40)}" is not an empty ` +
          `separator, so shrinking it would hide real text.`,
      );
    }
    rewrite(i + 1, setEmptySize(next.xml, t.halfPoints));
    changes.push({ what: "Tightened", detail: `${t.halfPoints / 2}pt after ${t.after.slice(0, 40)}…` });
  }

  /* --- 6b. emphasis for the human reader ------------------------------ */

  /* Runs LAST of the content operations, so it can reach text written by
     `replace`, `cloneAfter` and `addExperience` rather than only the
     template's own wording. A term that is not found is a hard error, for the
     same reason a missing `replace` anchor is: a silently skipped edit
     produces a CV that looks finished and is not. */
  for (const b of recipe.bold ?? []) {
    const i = findIndex((t) => t.startsWith(b.in), `a paragraph starting "${b.in}"`);
    const src = paragraphsNow()[i];
    const { xml: bolded, hit } = emboldenRuns(src.xml, b.terms);
    const missed = b.terms.filter((t) => !hit.has(t));
    if (missed.length) {
      throw new Error(
        `bold: ${missed.map((m) => `"${m}"`).join(", ")} not found in the paragraph ` +
          `starting "${b.in.slice(0, 40)}". A term that spans two runs cannot be ` +
          `emboldened - shorten it to a phrase inside one run.`,
      );
    }
    rewrite(i, bolded);
    changes.push({ what: "Bold", detail: `${b.terms.join(", ")}` });
  }

  /* --- 6c. headings travel with their content ------------------------- */

  /* Found on two built CVs, 2026-09-30: the
     SOFT AND TECHNICAL SKILLS heading was stranded at the foot of page 1 with
     every group under it on page 2, so page 2 opened with no blue-ruled title.
     Nothing in the template carried "keep with next" - not the heading style,
     not a single paragraph - so Word was free to break straight after any
     heading. Chain it explicitly: section heading table -> the padding line
     under it -> a skills group heading -> the 5pt spacer under that -> the
     first bullet. Every group heading is also given one common layout. */
  {
    const list = paragraphsNow();
    const tables = tableRanges(xml);
    const edits = new Map<number, (p: string) => string>();
    const add = (i: number, f: (p: string) => string) => {
      const prev = edits.get(i);
      edits.set(i, prev ? (p) => f(prev(p)) : f);
    };

    list.forEach((p, i) => {
      const tbl = tables.find((r) => p.start >= r.start && p.start < r.end);
      if (!tbl) return;
      add(i, withKeepNext);
      const next = list[i + 1];
      if (next && next.start >= tbl.end && textOf(next.xml) === "") add(i + 1, withKeepNext);
    });

    /* Only the owner's template has a skills section of this exact shape. Any
       other CV has no group headings to normalise, and nothing to exclude. */
    const hasSkills = list.some((p) => /^SOFT AND TECHNICAL SKILLS$/i.test(textOf(p.xml)));
    const { from, to, all } = hasSkills ? skillBounds() : { from: -1, to: -1, all: list };

    /* Entry titles too - a "Project  Apr 2024 - Jan 2025" title was left at the
       foot of page 1 with its description on page 2 on the General CV. A title
       line (job, university, degree, publication) is the one kind of paragraph
       outside the skills section whose every text-bearing run is bold; a body
       paragraph only ever has a few bold spans. */
    const allBold = (p: string) => {
      const runs = [...p.matchAll(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)]
        .map((m) => m[0])
        .filter((r) => /<w:t(?:\s[^>]*)?>[^<]*\S[^<]*<\/w:t>/.test(r));
      return runs.length > 0 && runs.every((r) => /<w:b\/>|<w:b w:val="(?:1|true)"\/>/.test(r));
    };
    list.forEach((p, i) => {
      if (i >= from && i < to) return;
      if (tables.some((r) => p.start >= r.start && p.start < r.end)) return;
      // Job, university and publication titles are bold through the Heading4
      // paragraph style; the degree lines are bold through their runs.
      const titleStyle = /<w:pStyle w:val="Heading4"\/>/.test(p.xml);
      if (textOf(p.xml) && (titleStyle || allBold(p.xml))) add(i, withKeepNext);
    });

    let groups = 0;
    for (let i = from + 1; i < to; i++) {
      if (!groupName(all[i].xml)) continue;
      groups += 1;
      add(i, normaliseGroupHeading);
      const next = all[i + 1];
      if (next && textOf(next.xml) === "") add(i + 1, withKeepNext);
    }

    for (const i of [...edits.keys()].sort((a, b) => b - a)) {
      const p = list[i];
      xml = xml.slice(0, p.start) + edits.get(i)!(p.xml) + xml.slice(p.end);
    }
    changes.push({ what: "Layout", detail: `headings kept with their content; ${groups} group headings normalised` });
  }

  /* --- 7. en dashes and em dashes ------------------------------------ */

  /* The template's date ranges are typed with en dashes ("Sep 2025 – Sep 2026"),
     which breaks their own hard rule. Sweep the visible text only - the XML
     attributes and formatting instructions must not be touched. */
  if (opts.fixDashes) {
    let hits = 0;
    xml = xml.replace(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g, (t) => {
      if (!/[–—]/.test(t)) return t;
      hits += 1;
      return t.replace(/[–—]/g, "-");
    });
    if (hits) changes.push({ what: "Dashes", detail: `${hits} en/em dashes replaced with "-"` });
  }

  zip.updateFile(DOC, Buffer.from(xml, "utf-8"));
  return { zip, changes };
}

/* ------------------------------------------------------------------ cli */

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function inspect() {
  const zip = new AdmZip(TEMPLATE());
  const xml = zip.readAsText(DOC);
  splitParagraphs(xml).forEach((p, i) => {
    const t = textOf(p.xml);
    if (!t) return;
    const bold = /<w:b\/>|<w:b\s/.test(p.xml) ? " [bold]" : "";
    console.log(`[${String(i).padStart(2)}]${bold} ${t.slice(0, 100)}`);
  });
}

async function main() {
  if (flag("inspect")) return inspect();

  const recipePath = arg("recipe");
  if (!recipePath) {
    console.error(
      "Usage: npm run cv:build -- --recipe ../applications/<slug>/cv-recipe.json [--dry-run]\n" +
        "       npm run cv:build -- --inspect",
    );
    process.exit(1);
  }

  const abs = path.resolve(process.cwd(), recipePath);
  const recipe: Recipe = JSON.parse(fs.readFileSync(abs, "utf-8"));

  const { zip, changes } = build(recipe, { fixDashes: !flag("keep-dashes") });

  const outName =
    arg("out") ??
    recipe.out ??
    (await (async () => {
      const db = new PrismaClient();
      try {
        return documentName((await getProfile(db)).name, "CV", recipe.company);
      } finally {
        await db.$disconnect();
      }
    })());
  const outPath = path.join(path.dirname(abs), outName);

  console.log(`\n\x1b[1m${recipe.role} @ ${recipe.company}\x1b[0m`);
  for (const c of changes) console.log(`  \x1b[36m${c.what.padEnd(20)}\x1b[0m ${c.detail}`);

  if (flag("dry-run")) {
    console.log(`\n\x1b[33mDry run - nothing written.\x1b[0m ${changes.length} changes.`);
    return;
  }

  zip.writeZip(outPath);
  console.log(`\n\x1b[32mWrote\x1b[0m ${outPath}`);

  /* The two-page limit, enforced rather than hoped for.
     A CV that runs to three pages does not get read to the end, so an
     over-length build is not published to the app - they must not be able to
     download and send one by accident. The file stays on disk to be trimmed. */
  const MAX_PAGES =
    recipe.maxPages === "template" ? Math.max(1, measurePages(TEMPLATE())?.pages ?? 2) : (recipe.maxPages ?? 2);
  const measured = measurePages(outPath);
  let overLength = false;

  if (!measured) {
    console.log(
      "\n\x1b[33mCould not measure the page count\x1b[0m (Word not available). " +
        "Check by hand that it fits on two pages.",
    );
  } else {
    const { pages, words, fill } = measured;
    overLength = pages > MAX_PAGES && !flag("allow-long");
    const colour = pages > MAX_PAGES ? "\x1b[31m" : "\x1b[32m";
    console.log(
      `\n${colour}${pages} page${pages === 1 ? "" : "s"}\x1b[0m, ${words} words, last page ${fill}% full`,
    );
    if (pages > MAX_PAGES) {
      console.log(
        `\x1b[31mOver the ${MAX_PAGES}-page limit.\x1b[0m Trim, in this order:\n` +
          "  1. CERTIFICATION - cut the section, or keep only what strengthens THIS job\n" +
          "  2. The least relevant skills group for this role, and its bullets\n" +
          "  3. The weakest bullet in each remaining group\n" +
          `  Then rerun. Use --allow-long only if they have said to.\n` +
          `  See what is spilling: powershell -File scripts/page-count.ps1 -Path "${outPath}" -Detail`,
      );
    }
  }

  /* Put it in the app too, so they never have to go looking through applications/
     for the file they are about to upload. One build, one file: the yellow review
     copy was turned off on 2026-09-03, so what lands on the job is the file they
     sends. */
  if (recipe.jobId && !flag("no-attach") && !overLength) {
    const prisma = new PrismaClient();
    try {
      const { attachment, replaced } = await registerArtifact(prisma, {
        jobId: recipe.jobId,
        kind: "TAILORED_CV",
        filename: outName,
        data: fs.readFileSync(outPath),
      });
      console.log(
        `\x1b[32m${replaced ? "Updated in" : "Added to"} the app\x1b[0m ` +
          `http://localhost:37370/jobs/${recipe.jobId}`,
      );
      console.log(`  direct download: /api/attachments/${attachment.id}?download`);

      /* Score it immediately, against the advert and any role profile uploaded
         with it. A tailored CV that reads beautifully and scores 48 never
         reaches the hiring manager it was written for, and the only moment that
         is cheap to find out is now, while the recipe is still open. */
      try {
        const { scoreAttachment } = await import("../src/lib/ats/run");
        const { report } = await scoreAttachment(prisma, attachment.id);
        const colour =
          report.score >= 75 ? "\x1b[32m" : report.score >= 65 ? "\x1b[33m" : "\x1b[31m";
        console.log(
          `\n${colour}ATS ${report.score.toFixed(1)}/100 - ${report.band}\x1b[0m  ${report.verdict}`,
        );
        const mustMissing = report.missing.filter(
          (m) => m.zone === "essential" || m.zone === "responsibility",
        );
        if (mustMissing.length) {
          console.log(
            `  \x1b[31mmissing required:\x1b[0m ${mustMissing.slice(0, 8).map((m) => m.term).join(", ")}` +
              (mustMissing.length > 8 ? ` +${mustMissing.length - 8} more` : ""),
          );
        }
        console.log(
          `  \x1b[2mfull report: npm run ats:score -- --job ${recipe.jobId}\x1b[0m`,
        );
      } catch (e) {
        console.log(
          `\x1b[33mATS scoring skipped:\x1b[0m ${e instanceof Error ? e.message : e}`,
        );
      }
    } catch (e) {
      console.error(
        `\x1b[33mBuilt the file but could not attach it:\x1b[0m ${
          e instanceof Error ? e.message : e
        }`,
      );
    } finally {
      await prisma.$disconnect();
    }
  }

  /* Into the vault straight away - applications/ and profile/ are out of git,
     so until this runs the new CV and its recipe exist only on this disk.
     Probe builds (--no-attach, the page-length binary search) are skipped so
     they do not each leave a revision; the Stop hook catches the last one. */
  if (!flag("no-attach")) {
    const { pushFiles } = await import("./vault");
    await pushFiles([outPath, abs], "cv:build");
  }

  // Fail the command so an over-length CV cannot be reported as done.
  if (overLength) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m`);
  process.exit(1);
});
