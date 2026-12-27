/**
 * Turn a cover-letter markdown file into a Word document that matches the CV.
 *
 *   npm run letter:build -- --file ../applications/<slug>/cover-letter.md
 *   npm run letter:build -- --job <jobId>        # pull the letter out of the app
 *   npm run letter:build -- --file ... --out Something.docx
 *
 * Styling comes from the CV template, so a letter and a CV sent together look
 * like one document set. See src/lib/letter-docx.ts.
 */

import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { parseLetter, renderLetterDocx } from "../src/lib/letter-docx";
import { registerArtifact } from "../src/lib/artifacts";
import { getProfile, nameStem } from "../src/lib/profile";
import { DATA_ROOT } from "../src/lib/paths";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function main() {
  const file = arg("file");
  const jobId = arg("job");

  if (!file && !jobId) {
    console.error(
      "Usage: npm run letter:build -- --file ../applications/<slug>/cover-letter.md [--out name.docx]\n" +
        "       npm run letter:build -- --job <jobId>",
    );
    process.exit(1);
  }

  let md: string;
  let outDir: string;
  let stem = "Cover_Letter";

  if (file) {
    const abs = path.resolve(process.cwd(), file);
    md = fs.readFileSync(abs, "utf-8");
    outDir = path.dirname(abs);
  } else {
    const prisma = new PrismaClient();
    const doc = await prisma.document.findFirst({
      where: { jobId, kind: "cover-letter" },
      orderBy: { version: "desc" },
      include: { job: { select: { company: true, title: true } } },
    });
    await prisma.$disconnect();
    if (!doc) throw new Error(`No cover letter stored for job ${jobId}. Run doc:add first.`);
    md = doc.content;
    stem = `Cover_Letter_${doc.job.company.replace(/[^A-Za-z0-9]+/g, "_")}`;
    outDir = path.join(DATA_ROOT, "applications");
    fs.mkdirSync(outDir, { recursive: true });
  }

  const letter = parseLetter(md);

  if (!letter.body.length) {
    throw new Error("Parsed no body paragraphs - check the markdown has blank lines between blocks.");
  }

  const buf = renderLetterDocx(letter);
  /* --out may carry a directory ("../applications/<slug>/X.docx"), so resolve
     it rather than joining, and keep the bare basename for the attachment.
     registerArtifact writes data/uploads/<jobId>/<filename>, and a filename
     with "../" in it walked out of that folder and failed the write. */
  const owner = await (async () => {
    const db = new PrismaClient();
    try {
      return nameStem((await getProfile(db)).name);
    } finally {
      await db.$disconnect();
    }
  })();
  const outArg = arg("out") ?? `${owner ? `${owner}_` : ""}${stem}.docx`;
  const outPath = path.resolve(outDir, outArg);
  const outName = path.basename(outPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buf);

  const words = letter.body.join(" ").split(/\s+/).filter(Boolean).length;
  console.log(`\n\x1b[1mCover letter\x1b[0m`);
  console.log(`  header      ${letter.header.length} lines${letter.header[0] ? ` (${letter.header[0]})` : ""}`);
  console.log(`  date        ${letter.date ?? "\x1b[33mnone\x1b[0m"}`);
  console.log(`  salutation  ${letter.salutation ?? "\x1b[33mnone\x1b[0m"}`);
  if (letter.subject) console.log(`  subject     ${letter.subject}`);
  console.log(`  body        ${letter.body.length} paragraphs, ${words} words`);
  console.log(`  sign-off    ${letter.signoff.join(" / ") || "\x1b[33mnone\x1b[0m"}`);
  if (words > 350) console.log(`  \x1b[33mOver 350 words - the skill's limit is 250-350.\x1b[0m`);
  console.log(`\n\x1b[32mWrote\x1b[0m ${outPath}`);

  /* Attach it to the job so it is downloadable from the board. A letter built
     from a loose file has no job to attach to unless --job is given as well. */
  const attachTo = jobId ?? arg("attach");
  if (attachTo) {
    const prisma = new PrismaClient();
    try {
      const { replaced } = await registerArtifact(prisma, {
        jobId: attachTo,
        kind: "COVER_LETTER",
        filename: outName,
        data: buf,
      });
      console.log(
        `\x1b[32m${replaced ? "Updated in" : "Added to"} the app\x1b[0m ` +
          `http://localhost:37370/jobs/${attachTo}`,
      );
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

  // Into the vault straight away: the letter and its markdown are out of git.
  const { pushFiles } = await import("./vault");
  await pushFiles(file ? [outPath, path.resolve(file)] : [outPath], "letter:build");
}

main().catch((e) => {
  console.error(`\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m`);
  process.exit(1);
});
