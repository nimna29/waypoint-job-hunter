/**
 * Re-run text extraction over PDFs that are already uploaded.
 *
 *   cd web
 *   npm run files:extract              # only attachments with no text yet
 *   npm run files:extract -- --all     # redo every PDF
 *
 * Needed because the extractor was broken: it imported a pdf-parse v1 path that
 * does not exist in v2, threw, and the error was swallowed - so every PDF ever
 * uploaded stored no text, and the jobs behind them stayed unscoreable. This
 * backfills them.
 */
import { PrismaClient } from "@prisma/client";
import { extractPdfText } from "../src/lib/pdf-text";
import { C, has } from "./sources/lib";

const prisma = new PrismaClient();

async function main() {
  const all = has("all");

  const rows = await prisma.attachment.findMany({
    where: {
      mimeType: "application/pdf",
      ...(all ? {} : { OR: [{ extractedText: null }, { extractedText: "" }] }),
    },
    select: { id: true, filename: true, data: true, jobId: true },
    orderBy: { createdAt: "asc" },
  });

  console.log(`${C.bold}PDF text extraction${C.reset}`);
  console.log(`  attachments  ${rows.length}${all ? " (all PDFs)" : " (missing text only)"}\n`);

  let ok = 0;
  let failed = 0;

  for (const a of rows) {
    const label = a.filename.slice(0, 52).padEnd(52);
    if (!a.data) {
      console.log(`  ${C.red}no bytes${C.reset} ${label} run: npm run files:sync -- --push`);
      failed++;
      continue;
    }

    const { text, error } = await extractPdfText(Buffer.from(a.data));
    if (!text) {
      console.log(`  ${C.red}failed${C.reset}   ${label} ${C.dim}${error ?? "unknown"}${C.reset}`);
      failed++;
      continue;
    }

    await prisma.attachment.update({ where: { id: a.id }, data: { extractedText: text } });
    console.log(`  ${C.green}ok${C.reset}       ${label} ${String(text.length).padStart(6)} chars`);
    ok++;
  }

  console.log(`\n${C.bold}Done.${C.reset} ${ok} extracted, ${failed} failed`);
  if (ok) {
    console.log(`${C.dim}Ask Claude to score the jobs behind these - the descriptions are readable now.${C.reset}`);
  }
}

main()
  .catch((e) => {
    console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
