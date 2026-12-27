/**
 * PDF text extraction, deliberately kept in a module of its own.
 *
 * `pdf-parse` embeds a full PDF.js build. Even though it is only ever reached
 * through a dynamic import, having it anywhere in a module that a route or page
 * imports statically drags it into Next's module graph, and the worker that
 * generates static paths dies on it - "Jest worker encountered child process
 * exceptions", thrown over an app whose requests were all succeeding.
 *
 * So nothing imports this file at the top level. The one caller reaches it with
 * `await import("@/lib/pdf-text")` at request time, which keeps PDF.js out of
 * the graph entirely rather than merely out of the bundle.
 */

/**
 * Extract the text of an uploaded PDF so the fit-scoring step can read a job
 * description that only exists as a file (Glassdoor, Totaljobs and LinkedIn all
 * block automated fetching, so the user saves the page as a PDF and uploads it).
 *
 * This uses the pdf-parse v2 class API. It previously imported
 * `pdf-parse/lib/pdf-parse.js`, which is a v1 path that does not exist in v2 -
 * the import threw, the catch swallowed it, and every single upload silently
 * stored no text at all. That quietly disabled the entire PDF fallback route,
 * which is the ONLY way to read a blocked posting. Hence the loud failure log
 * and the returned reason: a silent null here costs a job application.
 */
export async function extractPdfText(
  buf: Buffer,
): Promise<{ text: string | null; error?: string }> {
  let parser: { getText(): Promise<{ text?: string }>; destroy(): Promise<void> } | null = null;
  try {
    const { PDFParse } = await import("pdf-parse");
    parser = new PDFParse({ data: new Uint8Array(buf) });
    const result = await parser.getText();
    // Strip NUL characters. Some browser "Save as PDF" output extracts with
    // 0x00 bytes in it, and PostgreSQL refuses them in a text column ("invalid byte sequence for
    // encoding UTF8: 0x00") - so the upload saved the file to disk, then 500ed
    // on the insert and left an orphan with no Attachment row.
    const text = (result.text ?? "")
      .replace(/\u0000/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (text.length <= 40) {
      return { text: null, error: `only ${text.length} characters of text - is it a scan?` };
    }
    return { text };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("PDF text extraction failed:", message);
    return { text: null, error: message };
  } finally {
    await parser?.destroy().catch(() => {});
  }
}
