/**
 * Is anything personal about to be published? - `npm run privacy:check`.
 *
 * Scans every file git tracks or would add (what a commit and push would
 * publish) for:
 *   1. your own terms, one per line, in profile/private-terms.txt in the data
 *      folder - your name, email, phone, website, university, employers, the
 *      people you talk to. That file is personal, so it lives in the vault and
 *      never in git; without it only the generic checks run;
 *   2. generic personal data: email addresses, UK mobile numbers, LinkedIn
 *      profile links - with the obvious placeholders allowed.
 *
 * Exits 1 on any hit, so it can gate a push. Added 2026-11-21, before the code
 * moved to a repository that will one day be public: every line of a public
 * repo's history is public for good.
 *
 *   cd web
 *   npm run privacy:check
 *   npm run privacy:check -- --verbose     # also list which terms were checked
 */
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { DATA_ROOT } from "../src/lib/paths";

const C = { red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m", dim: "\x1b[2m", bold: "\x1b[1m", reset: "\x1b[0m" };
const verbose = process.argv.includes("--verbose");

const REPO = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const TERMS_FILE = path.join(DATA_ROOT, "profile", "private-terms.txt");

const terms = fs.existsSync(TERMS_FILE)
  ? fs
      .readFileSync(TERMS_FILE, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
  : [];

const GENERIC: { label: string; re: RegExp; allow?: RegExp }[] = [
  {
    label: "email address",
    re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.(?:com|co\.uk|ac\.uk|org|net|io|dev|me|uk)\b/g,
    allow: /@(example\.|users\.noreply\.github\.com|anthropic\.com)|noreply@/i,
  },
  { label: "UK mobile number", re: /(?:\+44\s?7|\b07)\d{3}\s?\d{3}\s?\d{3}\b/g, allow: /7700\s?900/ },
  { label: "LinkedIn profile", re: /linkedin\.com\/in\/[A-Za-z0-9_-]+/g, allow: /\/in\/(jane-smith|example|your-name)/ },
];

/**
 * The places your name is MEANT to be: the author credit. A personal term on
 * one of these lines is counted as a credit, not a hit. Only the terms are
 * let through - an email address or a phone number on the same line is still
 * caught, so `"author": "Name <email>"` fails as it should.
 */
const CREDITS: { file: RegExp; line: RegExp }[] = [
  { file: /^desktop\/package\.json$/, line: /^\s*"(author|maintainer)":/ },
  { file: /^LICENSE(\.md|\.txt)?$/i, line: /^\s*Copyright\b/i },
];

/**
 * Reference data that names every country, so it names yours too (2026-11-29):
 * the world list in lib/countries.ts. Only a line that is exactly one row of
 * that list - ["LK", "Name"], - is let through; the same term anywhere else in
 * the file, or anywhere else at all, is still a hit.
 */
const REFERENCE: { file: RegExp; line: RegExp }[] = [
  { file: /^web\/src\/lib\/countries\.ts$/, line: /^\s*\["[A-Z]{2}", "[^"]+"\],\s*$/ },
];

const SKIP = /(^|\/)package-lock\.json$|\.(png|jpg|jpeg|gif|ico|icns|woff2?|zip|pdf|docx)$/i;
// Tracked files plus new ones not yet committed - everything a commit would take.
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: REPO, encoding: "utf8" })
  .split("\n")
  .filter((f) => f && !SKIP.test(f));

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const termRes = terms.map((t) => ({ t, re: new RegExp(escape(t), "i") }));

let hits = 0;
let credits = 0;
let references = 0;
for (const f of files) {
  let text: string;
  try {
    text = fs.readFileSync(path.join(REPO, f), "utf8");
  } catch {
    continue;
  }
  if (text.includes("\u0000")) continue;
  const creditLines = CREDITS.filter((c) => c.file.test(f)).map((c) => c.line);
  const referenceLines = REFERENCE.filter((c) => c.file.test(f)).map((c) => c.line);
  text.split(/\r?\n/).forEach((line, i) => {
    const isCredit = creditLines.some((re) => re.test(line));
    const isReference = referenceLines.some((re) => re.test(line));
    for (const { t, re } of termRes) {
      if (re.test(line)) {
        if (isReference) {
          references++;
          if (verbose) console.log(`${C.dim}${f}:${i + 1}  reference data, allowed: ${line.trim().slice(0, 120)}${C.reset}`);
          continue;
        }
        if (isCredit) {
          credits++;
          if (verbose) console.log(`${C.dim}${f}:${i + 1}  credit, allowed: ${line.trim().slice(0, 120)}${C.reset}`);
          continue;
        }
        hits++;
        console.log(`${C.red}${f}:${i + 1}${C.reset}  your term "${t}"  ${C.dim}${line.trim().slice(0, 120)}${C.reset}`);
      }
    }
    for (const g of GENERIC) {
      for (const m of line.matchAll(g.re)) {
        if (g.allow?.test(m[0])) continue;
        hits++;
        console.log(`${C.red}${f}:${i + 1}${C.reset}  ${g.label} "${m[0]}"`);
      }
    }
  });
}

console.log(
  `\n${C.bold}${files.length} tracked files${C.reset} checked against ` +
    `${terms.length ? `${terms.length} personal term(s)` : `${C.yellow}no personal terms${C.reset}`} and ${GENERIC.length} generic patterns.`,
);
if (credits) console.log(`${C.dim}${credits} author credit line(s) allowed (CREDITS in this script; --verbose lists them).${C.reset}`);
if (references) console.log(`${C.dim}${references} reference-data line(s) allowed (REFERENCE in this script - the world country list).${C.reset}`);
if (!terms.length) {
  console.log(`${C.yellow}No ${TERMS_FILE} - add your name, email, phone and so on there, one per line.${C.reset}`);
}
if (verbose) for (const t of terms) console.log(`  ${C.dim}${t}${C.reset}`);
if (hits) {
  console.log(`${C.red}${C.bold}${hits} hit(s).${C.reset} Remove them before pushing.`);
  process.exitCode = 1;
} else {
  console.log(`${C.green}${C.bold}Clean.${C.reset}`);
}
