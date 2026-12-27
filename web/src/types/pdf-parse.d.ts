/**
 * pdf-parse ships types only for its package index, but the index runs a debug
 * harness that reads a sample file from disk and throws in a bundled context.
 * We import the lib entry point directly, so it needs its own declaration.
 */
declare module "pdf-parse/lib/pdf-parse.js" {
  interface PdfParseResult {
    numpages: number;
    numrender: number;
    info: Record<string, unknown>;
    metadata: unknown;
    version: string;
    text: string;
  }
  function pdfParse(dataBuffer: Buffer): Promise<PdfParseResult>;
  export default pdfParse;
}
