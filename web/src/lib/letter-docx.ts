import fs from "fs";
import AdmZip from "adm-zip";
import { cvTemplate } from "./paths";

/**
 * Turn a cover-letter markdown file into a Word document.
 *
 * The letter is NOT built from a blank document. It reuses the CV template's
 * zip - its styles, theme, fonts, page size, margins and footers - and swaps in
 * a freshly generated body. That is what makes a letter and a CV sent in the
 * same application look like they came from the same person.
 */

/* The template is the user's own Word CV - Settings > Storage & folders (lib/paths.ts). */
const DOC = "word/document.xml";
const RELS = "word/_rels/document.xml.rels";

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    // Their hard rule: no long dashes anywhere, including in text they pasted in.
    .replace(/[–—]/g, "-");

type RunOpts = { bold?: boolean; size?: number; color?: string };

/** One run. `size` is in points; Word stores half-points. */
function run(text: string, o: RunOpts = {}) {
  const props =
    o.bold || o.size || o.color
      ? `<w:rPr>${o.bold ? "<w:b/><w:bCs/>" : ""}${
          o.size ? `<w:sz w:val="${o.size * 2}"/><w:szCs w:val="${o.size * 2}"/>` : ""
        }${o.color ? `<w:color w:val="${o.color}"/>` : ""}</w:rPr>`
      : "";
  return `<w:r>${props}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

/** Split `**bold**` spans into separate runs so emphasis survives. */
function runs(text: string, o: RunOpts = {}) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("**") && part.endsWith("**")
        ? run(part.slice(2, -2), { ...o, bold: true })
        : run(part, o),
    )
    .join("");
}

type ParaOpts = RunOpts & { after?: number; align?: "left" | "center" | "right"; line?: number };

function pPr(o: ParaOpts) {
  const spacing = `<w:spacing w:after="${o.after ?? 160}" w:line="${o.line ?? 276}" w:lineRule="auto"/>`;
  const jc = o.align && o.align !== "left" ? `<w:jc w:val="${o.align}"/>` : "";
  return `<w:pPr>${spacing}${jc}</w:pPr>`;
}

function para(text: string, o: ParaOpts = {}) {
  return `<w:p>${pPr(o)}${runs(text, o)}</w:p>`;
}

/* ------------------------------------------------------------ hyperlinks */

/**
 * Header links - their request, 2026-11-07: the contact line of a letter must click
 * through, as it does on the CV. Only the HEADER is linked; a domain named in the
 * body (example.com in a paragraph) stays plain text, also their choice.
 *
 * An email becomes mailto:, anything shaped like a domain becomes https://. The
 * visible text is never changed. Emails are matched first so gmail.com inside an
 * address is not linked on its own.
 */
const LINK_RE =
  /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s|,;]*)?)/gi;

export function linkTarget(text: string): string {
  if (text.includes("@") && !/^https?:\/\//i.test(text)) return `mailto:${text}`;
  return /^https?:\/\//i.test(text) ? text : `https://${text}`;
}

/** Collects the external relationships the links need, with ids that cannot
    collide with the template's own rIdN entries. */
class LinkRels {
  readonly entries: { id: string; target: string }[] = [];
  add(target: string) {
    const id = `rIdLetterLink${this.entries.length + 1}`;
    this.entries.push({ id, target });
    return id;
  }
}

const escAttr = (s: string) => esc(s).replace(/"/g, "&quot;");

/** A header line with every email and web address written as a real Word hyperlink,
    in the template's own Hyperlink character style (blue, underlined). */
function linkedPara(text: string, o: ParaOpts, rels: LinkRels) {
  const out: string[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(run(text.slice(last, at), o));
    const id = rels.add(linkTarget(m[0]));
    const size = o.size ? `<w:sz w:val="${o.size * 2}"/><w:szCs w:val="${o.size * 2}"/>` : "";
    out.push(
      `<w:hyperlink r:id="${id}" w:history="1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/>${size}</w:rPr>` +
        `<w:t xml:space="preserve">${esc(m[0])}</w:t></w:r></w:hyperlink>`,
    );
    last = at + m[0].length;
  }
  if (last < text.length) out.push(run(text.slice(last), o));
  return `<w:p>${pPr(o)}${out.join("")}</w:p>`;
}

/* --------------------------------------------------------------- parsing */

export type Letter = {
  /** Header lines: name first, then contact details. */
  header: string[];
  date?: string;
  salutation?: string;
  /** Optional bold subject line, e.g. "Re: Junior Software Engineer (ref 12345)" */
  subject?: string;
  body: string[];
  /** "Yours faithfully," then the name. */
  signoff: string[];
};

/**
 * Parse the markdown the cover-letter skill writes.
 *
 * Blocks are separated by blank lines. A UK letter has a fixed shape, so the
 * blocks are classified by what they look like rather than by position: this
 * survives an extra blank line or a missing date without silently turning the
 * salutation into a body paragraph.
 */
export function parseLetter(md: string): Letter {
  const clean = md
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\r\n/g, "\n")
    .trim();

  const blocks = clean
    .split(/\n\s*\n/)
    .map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length);

  const letter: Letter = { header: [], body: [], signoff: [] };
  const isDate = (s: string) =>
    /^\d{1,2}\s+\w+\s+\d{4}$/.test(s) || /^\w+\s+\d{1,2},?\s+\d{4}$/.test(s);

  for (const [i, lines] of blocks.entries()) {
    const first = lines[0];
    /* Everything after the sign-off belongs to it: the name, and any links block
       under the name. Until 2026-11-07 a name written as its own block after a
       blank line fell into the body, which printed it ABOVE "Yours faithfully". */
    if (letter.signoff.length) {
      letter.signoff.push(...lines);
      continue;
    }
    if (i === 0 && !/^dear\b/i.test(first)) {
      letter.header = lines;
    } else if (lines.length === 1 && isDate(first)) {
      letter.date = first;
    } else if (/^dear\b/i.test(first)) {
      letter.salutation = lines.join(" ");
    } else if (/^(re|subject)\s*[:.]/i.test(first)) {
      letter.subject = lines.join(" ");
    } else if (/^(yours|kind regards|regards|sincerely)\b/i.test(first)) {
      letter.signoff = lines;
    } else {
      // A wrapped paragraph in the source is still one paragraph on the page.
      letter.body.push(lines.join(" "));
    }
  }

  // A sign-off that never matched leaves the name stranded at the end.
  if (!letter.signoff.length && letter.body.length > 1) {
    const last = letter.body[letter.body.length - 1];
    if (last.split(/\s+/).length <= 4) letter.signoff = [letter.body.pop()!];
  }

  return letter;
}

/* ---------------------------------------------------------------- render */

export function renderLetterDocx(letter: Letter, templatePath = cvTemplate()): Buffer {
  if (!fs.existsSync(templatePath)) {
    throw new Error(`CV template not found at ${templatePath} - it supplies the letter's styling.`);
  }
  const zip = new AdmZip(templatePath);
  const original = zip.readAsText(DOC);

  // Reuse the template's <w:document> tag so every namespace prefix it
  // declares stays valid, and its <w:sectPr> so page size, margins and the
  // footer references survive.
  const openTag = original.match(/<w:document[^>]*>/)?.[0];
  const sectPr = original.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/g)?.pop() ?? "";
  if (!openTag) throw new Error("Could not read the template's <w:document> element.");

  const [name, ...contact] = letter.header;
  const parts: string[] = [];
  const rels = new LinkRels();

  if (name) parts.push(para(name, { bold: true, size: 16, after: 40 }));
  for (const line of contact) parts.push(linkedPara(line, { size: 9.5, color: "444444", after: 40 }, rels));
  parts.push(para("", { after: 240 }));

  if (letter.date) parts.push(para(letter.date, { after: 240 }));
  if (letter.salutation) parts.push(para(letter.salutation, { after: 200 }));
  if (letter.subject) parts.push(para(letter.subject, { bold: true, after: 200 }));

  for (const p of letter.body) parts.push(para(p, { after: 200 }));

  parts.push(para("", { after: 120 }));
  for (const line of letter.signoff) parts.push(para(line, { after: 40 }));

  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `${openTag}<w:body>${parts.join("")}${sectPr}</w:body></w:document>`;

  zip.updateFile(DOC, Buffer.from(xml, "utf-8"));

  // Each header link needs an external relationship, or Word reports the file as corrupt.
  if (rels.entries.length) {
    const relsXml = zip.readAsText(RELS);
    const added = rels.entries
      .map(
        (r) =>
          `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" ` +
          `Target="${escAttr(r.target)}" TargetMode="External"/>`,
      )
      .join("");
    zip.updateFile(RELS, Buffer.from(relsXml.replace("</Relationships>", `${added}</Relationships>`), "utf-8"));
  }
  return zip.toBuffer();
}

/** Convenience: markdown in, .docx bytes out. */
export function letterMarkdownToDocx(md: string, templatePath?: string): Buffer {
  return renderLetterDocx(parseLetter(md), templatePath);
}

