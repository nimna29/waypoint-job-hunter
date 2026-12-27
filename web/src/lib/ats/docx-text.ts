/**
 * Read a .docx the way an ATS parser reads one.
 *
 * Real applicant tracking systems do not open Word. They unzip the file and
 * walk the XML, and they are much worse at it than Word is: text inside text
 * boxes, headers, footers and images is routinely dropped, and multi-column
 * layouts get read in the wrong order. So this module returns two things:
 *
 *   1. `text`  - what the parser would actually see, in reading order
 *   2. signals - the structural traps that make a parser lose content
 *
 * The signals matter as much as the text. A CV whose phone number lives in the
 * page header scores full marks with a human and loses its contact block in
 * Taleo, and the candidate never finds out why nobody called.
 *
 * Uses adm-zip, which is already a dependency (build-cv-docx.ts edits the same
 * XML). Nothing here shells out to Word, so it runs in the API route too.
 */

import AdmZip from "adm-zip";

export type DocSignals = {
  /** Characters of body text found inside <w:tbl> - parsers linearise these badly. */
  tableChars: number;
  /** Characters found in headers and footers - frequently dropped entirely. */
  headerFooterChars: number;
  /** Characters inside text boxes / shapes - the single worst offender. */
  textBoxChars: number;
  /** Number of embedded images. Text baked into an image is invisible. */
  images: number;
  /** Highest column count on any section. >1 scrambles reading order. */
  columns: number;
  /** Total characters of body text the parser recovered. */
  bodyChars: number;
};

export type ExtractedDoc = {
  text: string;
  /** Text of headers and footers, kept separately - it is NOT part of `text`. */
  headerFooterText: string;
  signals: DocSignals;
};

const strip = (xml: string) => xml.replace(/<[^>]+>/g, "");

/** Pull the readable text out of a run of WordprocessingML, preserving breaks. */
function xmlToText(xml: string): string {
  return (
    xml
      // Paragraph and row ends become newlines before tags are stripped.
      .replace(/<\/w:p>/g, "\n")
      .replace(/<\/w:tr>/g, "\n")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<w:tab[^>]*\/>/g, " ")
      // Cell boundaries become spaces so "React | Node" does not become "ReactNode".
      .replace(/<\/w:tc>/g, " ")
      .replace(/<[^>]+>/g, "")
      // XML entities.
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Total length of the text inside every occurrence of a block element. */
function charsInside(xml: string, tag: string): number {
  const re = new RegExp(`<${tag}[ >][\\s\\S]*?<\\/${tag}>`, "g");
  let total = 0;
  for (const m of xml.match(re) ?? []) total += strip(m).replace(/\s+/g, " ").trim().length;
  return total;
}

export function extractDocx(buf: Buffer): ExtractedDoc {
  const zip = new AdmZip(buf);
  const entry = zip.getEntry("word/document.xml");
  if (!entry) throw new Error("not a Word document - word/document.xml is missing");
  const doc = zip.readAsText(entry);

  /* Headers and footers are separate parts. Their text is extracted but kept
     out of `text`, because the point of the exercise is to show what a parser
     that ignores them would be left with. */
  let headerFooterText = "";
  for (const e of zip.getEntries()) {
    if (/^word\/(header|footer)\d*\.xml$/.test(e.entryName)) {
      const t = xmlToText(zip.readAsText(e));
      if (t) headerFooterText += (headerFooterText ? "\n" : "") + t;
    }
  }

  const text = xmlToText(doc);

  const columns = Math.max(
    1,
    ...[...doc.matchAll(/<w:cols[^>]*w:num="(\d+)"/g)].map((m) => Number(m[1]) || 1),
  );

  return {
    text,
    headerFooterText,
    signals: {
      tableChars: charsInside(doc, "w:tbl"),
      headerFooterChars: headerFooterText.replace(/\s+/g, " ").trim().length,
      textBoxChars: charsInside(doc, "w:txbxContent"),
      images: (doc.match(/<(w:drawing|w:pict)[ >]/g) ?? []).length,
      columns,
      bodyChars: text.replace(/\s+/g, " ").trim().length,
    },
  };
}

/**
 * Extract text from whatever the file happens to be.
 *
 * PDF goes through `@/lib/pdf-text`, which is imported dynamically on purpose -
 * see the long comment at the top of that file. Importing it statically drags
 * PDF.js into the Next module graph and kills the static-path worker.
 */
export async function extractAnyDocument(
  filename: string,
  buf: Buffer,
): Promise<ExtractedDoc & { error?: string }> {
  const ext = filename.toLowerCase().split(".").pop() ?? "";

  if (ext === "docx") return extractDocx(buf);

  if (ext === "pdf") {
    /* Relative, not "@/lib/pdf-text": this module is also imported by the
       tsx CLI script, which does not resolve the tsconfig path alias. Still a
       dynamic import, which is the part that keeps PDF.js out of Next's graph. */
    const { extractPdfText } = await import("../pdf-text");
    const { text, error } = await extractPdfText(buf);
    const body = text ?? "";
    return {
      text: body,
      headerFooterText: "",
      error,
      signals: {
        tableChars: 0,
        headerFooterChars: 0,
        textBoxChars: 0,
        images: 0,
        columns: 1,
        bodyChars: body.replace(/\s+/g, " ").trim().length,
      },
    };
  }

  // .txt, .md and anything else that is already text.
  const body = buf.toString("utf-8");
  return {
    text: body,
    headerFooterText: "",
    signals: {
      tableChars: 0,
      headerFooterChars: 0,
      textBoxChars: 0,
      images: 0,
      columns: 1,
      bodyChars: body.replace(/\s+/g, " ").trim().length,
    },
  };
}
