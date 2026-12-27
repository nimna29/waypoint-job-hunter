/**
 * Measure a cover letter against the user's real writing, and against the UK
 * cover-letter conventions.
 *
 *   npm run style:check -- ../applications/<slug>/cover-letter.md
 *   npm run style:check -- <file> --corpus      # recompute the baseline first
 *
 * WHY THIS EXISTS. Their letters were being written to a summary of their style
 * rather than to the style itself, and an AI detector scored one at 55%. The
 * fixes applied by feel made it worse: a rewrite full of short punchy fragments
 * moved the rhythm further from their actual prose, which averages 17 words a
 * sentence with only 11% under ten.
 *
 * The baseline below is measured from `My Writing Style - Extracted Data.txt`
 * (their own long-form reports, ~11k words of clean prose). Numbers, not vibes.
 */

import fs from "fs";
import path from "path";
import { DATA_ROOT } from "../src/lib/paths";

const CORPUS = path.join(DATA_ROOT, "My Writing Style - Extracted Data.txt");

/** Measured from the corpus on 2026-08-22. Recompute with --corpus. */
const BASELINE = {
  sentenceMean: 16.9,
  sentenceMedian: 16,
  sentenceStdev: 6.5,
  pctUnder10: 11,
  pctOver25: 10,
  sentencesPerParagraph: 3.8,
};

/**
 * Connectives they do NOT use. Their absence from 11k words of their own writing
 * is the single clearest signal: these are the joins of formal academic and
 * generated prose, and they reach for "because" instead.
 */
const FOREIGN_CONNECTIVES = [
  "However", "Therefore", "Furthermore", "Moreover", "Additionally",
  "In addition", "Consequently", "Nevertheless", "Nonetheless", "Thus",
];

/** Their own joins, in corpus frequency order. */
const HIS_CONNECTIVES = ["because", "Because of this", "Also", "Based on", "which means", "since"];

/** Phrases that read as generated, from profile/writing-voice.md. */
const AI_TELLS = [
  "delve", "leverage", "passionate about", "thrilled", "excited to", "robust solution",
  "cutting-edge", "fast-paced", "I am writing to express", "testament to", "seamlessly",
  "wealth of experience", "proven track record", "hit the ground running", "dynamic environment",
  "synergy", "game-changer", "in today's", "landscape", "realm of", "underscore",
];

/** What the UK guidance requires: Indeed UK, National Careers Service, Oxford. */
const REQUIRED = [
  {
    label: "says where the role was seen",
    // Widened after a letter that named its job board was reported as missing
    // this. A false "MISSING" here is worse than no check - it invites an edit
    // to a letter that was already correct.
    test: (t: string) =>
      /(indeed|linkedin|advert|advertised|website|reed|glassdoor|hackajob|adzuna|totaljobs|cv-?library|otta|company site|careers page)/i.test(t),
  },
  { label: "names the job title", test: (t: string) => /\bre:|role|position|vacancy\b/i.test(t) },
  { label: "refers to the CV", test: (t: string) => /\b(cv|curriculum vitae|résumé|resume)\b/i.test(t) },
  { label: "asks for something (interview/discussion)", test: (t: string) => /\b(discuss|interview|hear from you|talk about|welcome the chance)\b/i.test(t) },
  { label: "thanks the reader", test: (t: string) => /\bthank you\b/i.test(t) },
];

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const sentencesOf = (t: string) =>
  t.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);

function stats(lens: number[]) {
  const n = lens.length;
  const mean = lens.reduce((a, b) => a + b, 0) / n;
  const sorted = [...lens].sort((a, b) => a - b);
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const stdev = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  return { n, mean, median, stdev };
}

/** Pull the letter's body: between the Re:/salutation and the sign-off. */
function bodyParagraphs(md: string): string[] {
  const lines = md.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  const start = lines.findIndex((l) => /^(re:|subject:)/i.test(l.trim()));
  const salut = lines.findIndex((l) => /^dear\b/i.test(l.trim()));
  const from = (start >= 0 ? start : salut) + 1;
  const end = lines.findIndex((l) => /^(yours|kind regards|regards)\b/i.test(l.trim()));
  return lines.slice(from, end < 0 ? undefined : end).map((l) => l.trim()).filter(Boolean);
}

/** Recompute the baseline from the corpus, the same way the constants were made. */
function measureCorpus() {
  const raw = fs.readFileSync(CORPUS, "utf-8").replace(/\*+/g, "");
  const paras = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !l.startsWith("|") &&
        !l.startsWith("#") &&
        !l.startsWith("-") &&
        !/^(Figure|Table|Appendix|References|Contents|Part \d|Available|See )/.test(l) &&
        !/^\d/.test(l) &&
        words(l) >= 12 &&
        !l.includes("http") &&
        (l.match(/\(/g) ?? []).length <= 4,
    );
  const perPara = paras.map(sentencesOf).filter((p) => p.length);
  const lens = perPara.flat().map(words);
  const s = stats(lens);
  console.log("\n\x1b[1mCorpus baseline\x1b[0m (their own long-form writing)");
  console.log(`  paragraphs ${perPara.length}  sentences ${s.n}  words ${lens.reduce((a, b) => a + b, 0)}`);
  console.log(
    `  mean ${s.mean.toFixed(1)}  median ${s.median}  stdev ${s.stdev.toFixed(1)}  ` +
      `under-10 ${((100 * lens.filter((n) => n < 10).length) / s.n).toFixed(0)}%  ` +
      `over-25 ${((100 * lens.filter((n) => n > 25).length) / s.n).toFixed(0)}%`,
  );
  console.log(
    `  sentences per paragraph ${(perPara.reduce((a, p) => a + p.length, 0) / perPara.length).toFixed(1)}`,
  );
}

const G = "\x1b[32m", R = "\x1b[31m", Y = "\x1b[33m", D = "\x1b[0m", B = "\x1b[1m";

function verdict(actual: number, target: number, tolerance: number) {
  const off = Math.abs(actual - target);
  return off <= tolerance ? `${G}ok${D}` : off <= tolerance * 2 ? `${Y}close${D}` : `${R}off${D}`;
}

function main() {
  const file = process.argv[2];
  if (process.argv.includes("--corpus")) measureCorpus();
  if (!file || file.startsWith("--")) {
    if (!process.argv.includes("--corpus")) {
      console.error("Usage: npm run style:check -- <cover-letter.md> [--corpus]");
      process.exit(1);
    }
    return;
  }

  const md = fs.readFileSync(path.resolve(process.cwd(), file), "utf-8");
  const paras = bodyParagraphs(md);
  if (!paras.length) throw new Error("Found no body paragraphs - is this a cover letter?");

  const perPara = paras.map(sentencesOf);
  const lens = perPara.flat().map(words);
  const s = stats(lens);
  const total = lens.reduce((a, b) => a + b, 0);
  const under10 = (100 * lens.filter((n) => n < 10).length) / s.n;
  const over25 = (100 * lens.filter((n) => n > 25).length) / s.n;
  const spp = perPara.reduce((a, p) => a + p.length, 0) / perPara.length;

  console.log(`\n${B}${path.basename(file)}${D}   ${paras.length} paragraphs, ${total} words`);

  console.log(`\n${B}Rhythm${D}  (target = their own prose)`);
  const row = (label: string, actual: string, target: string, v: string) =>
    console.log(`  ${label.padEnd(24)}${actual.padEnd(10)}${("target " + target).padEnd(16)}${v}`);
  row("sentence mean", s.mean.toFixed(1), String(BASELINE.sentenceMean), verdict(s.mean, BASELINE.sentenceMean, 1.5));
  row("sentence median", String(s.median), String(BASELINE.sentenceMedian), verdict(Number(s.median), BASELINE.sentenceMedian, 2));
  row("spread (stdev)", s.stdev.toFixed(1), String(BASELINE.sentenceStdev), verdict(s.stdev, BASELINE.sentenceStdev, 1.5));
  row("under 10 words", under10.toFixed(0) + "%", BASELINE.pctUnder10 + "%", verdict(under10, BASELINE.pctUnder10, 6));
  row("over 25 words", over25.toFixed(0) + "%", BASELINE.pctOver25 + "%", verdict(over25, BASELINE.pctOver25, 6));
  row("sentences/paragraph", spp.toFixed(1), String(BASELINE.sentencesPerParagraph), verdict(spp, BASELINE.sentencesPerParagraph, 1));

  console.log(`\n${B}Paragraph shape${D}  (each should end on a shorter sentence than its own mean)`);
  perPara.forEach((p, i) => {
    const l = p.map(words);
    const m = l.reduce((a, b) => a + b, 0) / l.length;
    const ends = l[l.length - 1];
    const mark = ends <= m ? `${G}ends short${D}` : `${Y}ends long${D}`;
    console.log(`  P${i + 1}  [${l.join(", ")}]  mean ${m.toFixed(1)}  ${mark}`);
  });

  const body = paras.join(" ");
  const sents = sentencesOf(body);

  console.log(`\n${B}Patterns${D}`);
  const iStart = sents.filter((x) => x.startsWith("I ")).length;
  console.log(
    `  sentences opening "I"   ${iStart}/${sents.length}   ` +
      (iStart / sents.length > 0.3 ? `${R}too many - Oxford lists this as a mistake${D}` : `${G}ok${D}`),
  );
  const foreign = FOREIGN_CONNECTIVES.filter((w) => new RegExp(`\\b${w}\\b`).test(body));
  console.log(
    `  connectives they never use ${foreign.length ? `${R}${foreign.join(", ")}${D}` : `${G}none${D}`}`,
  );
  const their = HIS_CONNECTIVES.filter((w) => new RegExp(`\\b${w}\\b`).test(body));
  console.log(`  their own connectives     ${their.length ? `${G}${their.join(", ")}${D}` : `${Y}none present${D}`}`);
  const tells = AI_TELLS.filter((w) => body.toLowerCase().includes(w.toLowerCase()));
  console.log(`  AI tells                ${tells.length ? `${R}${tells.join(", ")}${D}` : `${G}none${D}`}`);
  const dashes = (body.match(/[–—]/g) ?? []).length;
  console.log(`  en/em dashes            ${dashes ? `${R}${dashes} found${D}` : `${G}none${D}`}`);

  // Three clauses of near-equal weight in one sentence is the clearest tell.
  const triads = sents.filter((x) => {
    const parts = x.split(/,\s+(?=[a-z])/).map(words).filter((n) => n > 3);
    if (parts.length < 3) return false;
    return Math.max(...parts) - Math.min(...parts) <= 4;
  });
  console.log(
    `  balanced triads         ${triads.length ? `${R}${triads.length}${D} - split them` : `${G}none${D}`}`,
  );
  triads.forEach((t) => console.log(`      ${Y}${t.slice(0, 100)}${D}`));

  console.log(`\n${B}UK cover-letter conventions${D}`);
  for (const r of REQUIRED) {
    console.log(`  ${r.test(md) ? `${G}yes${D}` : `${R}MISSING${D}`}  ${r.label}`);
  }
  const named = /^dear\s+(?!hiring|sir|madam|recruitment)/im.test(md);
  const faithfully = /yours faithfully/i.test(md);
  const ok = named ? !faithfully : faithfully;
  console.log(
    `  ${ok ? `${G}yes${D}` : `${R}WRONG${D}`}  sign-off matches greeting ` +
      `(named -> sincerely, unnamed -> faithfully)`,
  );
  if (total > 400) console.log(`  ${Y}${total} words - aim for one side of A4, roughly 300-350${D}`);
}

main();
