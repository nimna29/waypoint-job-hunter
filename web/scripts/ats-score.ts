/**
 * Run the ATS simulator over a tailored CV and print what a real screening
 * system would do with it.
 *
 *   npm run ats:score -- --job <jobId>              every CV held against a job
 *   npm run ats:score -- --file ../applications/x/cv.docx --job <jobId>
 *   npm run ats:score -- --job <jobId> --verbose    also list what matched
 *   npm run ats:score -- --job <jobId> --no-save    print only, write nothing
 *
 * The missing-requirements list is the actionable half: everything in it is a
 * phrase the advert uses that the CV never says, ranked by how much the filter
 * cares. Fix the top of that list and the score moves.
 */

import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { extractAnyDocument } from "../src/lib/ats/docx-text";
import { scoreCv, type AtsReport } from "../src/lib/ats/score";
import { jobTextFor, scoreJobCvs, isHighlightedCopy } from "../src/lib/ats/run";

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
};

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function bar(score: number, max: number, width = 18) {
  const filled = max ? Math.round((score / max) * width) : 0;
  const pct = max ? score / max : 0;
  const colour = pct >= 0.8 ? C.green : pct >= 0.55 ? C.yellow : C.red;
  return `${colour}${"#".repeat(filled)}${C.dim}${".".repeat(Math.max(0, width - filled))}${C.reset}`;
}

function print(label: string, report: AtsReport, verbose: boolean) {
  const colour = report.score >= 75 ? C.green : report.score >= 65 ? C.yellow : C.red;

  console.log(`\n${C.bold}${label}${C.reset}`);
  console.log(
    `${colour}${C.bold}  ATS score ${report.score.toFixed(1)} / 100  -  ${report.band}${C.reset}`,
  );
  console.log(`  ${C.dim}${report.verdict}${C.reset}\n`);

  for (const c of report.components) {
    console.log(
      `  ${c.label.padEnd(34)} ${bar(c.score, c.max)} ${String(c.score).padStart(5)} / ${String(c.max).padEnd(3)} ${C.dim}${c.detail}${C.reset}`,
    );
  }

  const mustMissing = report.missing.filter(
    (m) => m.zone === "essential" || m.zone === "responsibility",
  );

  if (mustMissing.length) {
    console.log(
      `\n  ${C.red}${C.bold}Missing, and the advert treats them as required${C.reset} ${C.dim}(highest impact first)${C.reset}`,
    );
    for (const m of mustMissing.slice(0, 18)) {
      console.log(
        `    ${C.red}x${C.reset} ${m.term.padEnd(30)} ${C.dim}${m.zone}, said ${m.count}x, weight ${m.weight.toFixed(1)}${m.discovered ? ", not in dictionary" : ""}${C.reset}`,
      );
    }
    if (mustMissing.length > 18) console.log(`    ${C.dim}...and ${mustMissing.length - 18} more${C.reset}`);
  }

  const niceMissing = report.missing.filter(
    (m) => m.zone !== "essential" && m.zone !== "responsibility",
  );
  if (niceMissing.length) {
    console.log(
      `\n  ${C.yellow}Missing desirables${C.reset} ${C.dim}${niceMissing.map((m) => m.term).join(", ")}${C.reset}`,
    );
  }

  if (report.weak.length) {
    console.log(`\n  ${C.yellow}Thin - present but easy to miss${C.reset}`);
    for (const w of report.weak.slice(0, 10)) {
      const why = "only in a keyword list, no sentence backs it up";
      console.log(`    ${C.yellow}~${C.reset} ${w.term.padEnd(30)} ${C.dim}${why}${C.reset}`);
    }
  }

  if (report.issues.length) {
    console.log(`\n  ${C.bold}Document issues${C.reset}`);
    for (const i of report.issues) {
      const mark = i.severity === "critical" ? `${C.red}!!${C.reset}` : i.severity === "warning" ? `${C.yellow} !${C.reset}` : `${C.dim} -${C.reset}`;
      console.log(`   ${mark} ${i.message}`);
      console.log(`      ${C.dim}${i.fix}${C.reset}`);
    }
  }

  if (verbose) {
    console.log(`\n  ${C.green}Matched${C.reset}`);
    for (const m of report.matched) {
      console.log(
        `    ${C.green}+${C.reset} ${m.term.padEnd(30)} ${C.dim}${m.zone}, ${m.hits}x in CV [${m.sections.join(", ")}]${C.reset}`,
      );
    }
  }

  console.log(
    `\n  ${C.dim}${report.stats.cvWords} words read, ${report.stats.mustHavesMatched}/${report.stats.mustHaves} required terms matched, title similarity ${report.stats.titleMatch}%${C.reset}`,
  );
}

async function main() {
  const jobId = arg("job");
  const file = arg("file");
  const verbose = flag("verbose");

  if (!jobId && !file) {
    console.error(
      "Usage:\n" +
        "  npm run ats:score -- --job <jobId>\n" +
        "  npm run ats:score -- --file <path to .docx> --job <jobId>\n" +
        "  npm run ats:score -- --file <cv> --jd <job description file> --title \"IT Support Analyst\"",
    );
    process.exit(1);
  }

  /* Fully offline mode: a file on disk against a job description on disk.
     Useful for checking a CV before the job exists in the app at all. */
  const jdFile = arg("jd");
  if (file && jdFile) {
    const doc = await extractAnyDocument(file, fs.readFileSync(path.resolve(file)));
    const jobText = fs.readFileSync(path.resolve(jdFile), "utf-8");
    const report = scoreCv({
      cvText: doc.text,
      cvHeaderFooterText: doc.headerFooterText,
      signals: doc.signals,
      jobTitle: arg("title") ?? "",
      jobText,
      company: arg("company") ?? "",
    });
    print(path.basename(file), report, verbose);
    return;
  }

  const prisma = new PrismaClient();
  try {
    if (file) {
      const { text: jobText, sources } = await jobTextFor(prisma, jobId!);
      const job = await prisma.job.findUnique({
        where: { id: jobId! },
        select: { title: true, company: true },
      });
      if (!job) throw new Error(`no job ${jobId}`);
      const doc = await extractAnyDocument(file, fs.readFileSync(path.resolve(file)));
      const report = scoreCv({
        cvText: doc.text,
        cvHeaderFooterText: doc.headerFooterText,
        signals: doc.signals,
        jobTitle: job.title,
        jobText,
        company: job.company,
      });
      console.log(
        `${C.dim}Scored against: ${sources.join(" + ")} (${jobText.length} chars)${C.reset}`,
      );
      print(`${path.basename(file)} -> ${job.title} @ ${job.company}`, report, verbose);
      return;
    }

    const job = await prisma.job.findUnique({
      where: { id: jobId! },
      select: { title: true, company: true },
    });
    if (!job) throw new Error(`no job ${jobId}`);

    const { sources, text } = await jobTextFor(prisma, jobId!);
    console.log(`${C.dim}Scored against: ${sources.join(" + ")} (${text.length} chars)${C.reset}`);

    if (flag("no-save")) {
      const cvs = await prisma.attachment.findMany({
        where: { jobId: jobId!, kind: "TAILORED_CV" },
        select: { id: true, filename: true, data: true },
      });
      for (const cv of cvs) {
        if (isHighlightedCopy(cv.filename) || !cv.data) continue;
        const doc = await extractAnyDocument(cv.filename, Buffer.from(cv.data));
        const report = scoreCv({
          cvText: doc.text,
          cvHeaderFooterText: doc.headerFooterText,
          signals: doc.signals,
          jobTitle: job.title,
          jobText: text,
          company: job.company,
        });
        print(`${cv.filename} -> ${job.title} @ ${job.company}`, report, verbose);
      }
      return;
    }

    const results = await scoreJobCvs(prisma, jobId!);
    if (!results.length) {
      console.log(
        `${C.yellow}No tailored CV attached to this job yet.${C.reset} Build one with cv:build, or pass --file.`,
      );
      return;
    }
    for (const r of results) print(`${r.filename} -> ${job.title} @ ${job.company}`, r.report, verbose);
    console.log(`\n${C.green}Saved to the app${C.reset} http://localhost:37370/jobs/${jobId}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
  process.exit(1);
});
