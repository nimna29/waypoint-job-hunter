/**
 * Keep an assessment's PLAN / TASKS / NOTES markdown in sync with a job's notes
 * in the app.
 *
 * Requested 2026-09-02, before a timed take-home assessment: the session
 * running inside the assessment clone writes markdown; they read the job page.
 * Nobody should have to remember a command in the middle of a 90-minute timed
 * test, so this watches the files and pushes every save straight through.
 *
 * THE FILES LIVE IN THE ASSESSMENT CLONE, not in this repo. The session working in the
 * clone edits them there, and they are kept out of the clone's git through
 * .git/info/exclude, so they never reach the diff their reviewer reads. Pointing this at
 * the copies under assessments/ instead would sync a snapshot that stopped updating the
 * moment the test started.
 *
 * A per-assessment alias in package.json, carrying the job id and the clone path,
 * saves typing them during the test. The general form:
 *
 *   npm run note:sync -- --job <id> --dir <path to the clone> --watch
 *   npm run note:sync -- --match Acme --dir <path> --watch
 *   npm run note:sync -- --job <id> --dir <path> --dry-run
 *
 * WHAT IT WILL NEVER DO IS OVERWRITE NOTES TYPED BY HAND. Everything it
 * writes lives below a marker heading; anything above that marker is theirs and is
 * copied through untouched on every sync. Below the marker is rebuilt from the
 * files each time, so syncing fifty times leaves one clean section rather than
 * fifty stacked copies - which is the whole reason this is not just note:add on
 * a loop.
 *
 * Files are read in a fixed order so the note always reads the same way:
 * PLAN (the approach), TASKS (what is done and what is left), NOTES (what
 * happened and why). A missing file is skipped silently - the point is that the
 * other session can create them when it needs them.
 */

import fs from "fs";
import path from "path";
import { Prisma, PrismaClient } from "@prisma/client";
import { tiptapToText } from "../src/lib/utils";
import { markdownToTiptap, inline, para, type Node } from "./lib/markdown-tiptap";

const prisma = new PrismaClient();
const args = process.argv.slice(2);

function arg(name: string) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
function flag(name: string) {
  return args.includes(`--${name}`);
}

/** The heading that separates their own notes (above) from synced ones (below). */
const MARKER = "Assessment log";

/** Read in this order; the heading is what they see on the job page. */
const FILES: { file: string; heading: string }[] = [
  { file: "PLAN.md", heading: "Plan" },
  { file: "TASKS.md", heading: "Tasks" },
  { file: "NOTES.md", heading: "Notes" },
];

function headingNode(level: number, text: string): Node {
  return { type: "heading", attrs: { level }, content: inline(text) };
}

function textOfHeading(node: Node): string | null {
  if (node?.type !== "heading") return null;
  const content = (node as { content?: { text?: string }[] }).content ?? [];
  return content.map((c) => c.text ?? "").join("").trim();
}

/** Build the synced section from whatever files exist right now. */
function buildSection(dir: string): { blocks: Node[]; found: string[] } {
  const found: string[] = [];
  const blocks: Node[] = [
    headingNode(2, MARKER),
    para(
      `Synced from ${path.basename(dir)} at ${new Date().toLocaleString("en-GB")}. ` +
        `Everything above this heading is yours and is never touched.`,
    ),
  ];

  for (const { file, heading } of FILES) {
    const full = path.join(dir, file);
    if (!fs.existsSync(full)) continue;
    const raw = fs.readFileSync(full, "utf8").trim();
    if (!raw) continue;
    found.push(file);
    blocks.push(headingNode(3, heading));
    blocks.push(...markdownToTiptap(raw));
  }

  if (found.length === 0) {
    blocks.push(para("No PLAN.md, TASKS.md or NOTES.md in the folder yet."));
  }
  return { blocks, found };
}

async function resolveJob() {
  const id = arg("job");
  if (id) {
    const job = await prisma.job.findUnique({ where: { id } });
    if (!job) throw new Error(`No job with id ${id}`);
    return job;
  }
  const match = arg("match");
  if (!match) throw new Error("Pass either --job <id> or --match <text>");
  const found = await prisma.job.findMany({
    where: {
      OR: [
        { title: { contains: match, mode: "insensitive" } },
        { company: { contains: match, mode: "insensitive" } },
      ],
    },
  });
  if (found.length === 0) throw new Error(`No job matches "${match}"`);
  if (found.length > 1) {
    throw new Error(
      `"${match}" matches ${found.length} jobs:\n` +
        found.map((j) => `  ${j.id}  ${j.title} @ ${j.company}`).join("\n") +
        "\nUse --job <id>.",
    );
  }
  return found[0];
}

async function syncOnce(jobId: string, dir: string, dryRun: boolean) {
  const { blocks, found } = buildSection(dir);

  const job = await prisma.job.findUnique({ where: { id: jobId } });
  if (!job) throw new Error(`No job with id ${jobId}`);

  const existing = (job.notesJson as { type?: string; content?: Node[] } | null) ?? null;
  const existingContent = Array.isArray(existing?.content) ? existing!.content! : [];

  // Everything from the marker heading onward is ours to replace. Anything
  // before it is theirs, and survives untouched.
  let cut = existingContent.findIndex((n) => textOfHeading(n) === MARKER);
  if (cut === -1) cut = existingContent.length;
  const kept = existingContent.slice(0, cut);

  // The separator we add below sits just above the marker, so it lands inside
  // `kept` on the next pass and a fresh one gets added after it. Left alone that
  // is one stray horizontal rule per save - dozens of them over a 90-minute test.
  // Drop any trailing rules before re-adding exactly one.
  while (kept.length > 0 && kept[kept.length - 1]?.type === "horizontalRule") kept.pop();

  const content = kept.length > 0 ? [...kept, { type: "horizontalRule" }, ...blocks] : blocks;
  const doc = { type: "doc", content };
  const text = tiptapToText(doc);

  const label = found.length ? found.join(", ") : "nothing yet";
  if (dryRun) {
    console.log(
      `\x1b[33mDry run\x1b[0m  ${label}  ->  kept ${kept.length} of their block(s), ` +
        `writing ${blocks.length}, ${text.length} chars total`,
    );
    console.log("\n" + text.slice(0, 800) + (text.length > 800 ? "\n..." : ""));
    return;
  }

  await prisma.job.update({
    where: { id: jobId },
    data: { notesJson: doc as unknown as Prisma.InputJsonObject, notesText: text },
  });

  const stamp = new Date().toLocaleTimeString("en-GB");
  console.log(
    `\x1b[32m${stamp}\x1b[0m  synced ${label}  ` +
      `(kept ${kept.length} of theirs, wrote ${blocks.length}, ${text.length} chars)`,
  );
}

async function main() {
  const dirArg = arg("dir");
  if (!dirArg) {
    throw new Error(
      "Pass --dir <folder holding PLAN.md / TASKS.md / NOTES.md>, and --job <id> or --match <company>.",
    );
  }
  const dir = path.resolve(dirArg);
  if (!fs.existsSync(dir)) throw new Error(`No such folder: ${dir}`);

  const job = await resolveJob();
  const dryRun = flag("dry-run");

  console.log(`\x1b[36mAssessment note sync\x1b[0m`);
  console.log(`  job     ${job.title} @ ${job.company}`);
  console.log(`  folder  ${dir}`);
  console.log(`  page    http://localhost:37370/jobs/${job.id}`);
  console.log(`  files   ${FILES.map((f) => f.file).join(", ")}`);
  console.log("");

  await syncOnce(job.id, dir, dryRun);

  if (!flag("watch") || dryRun) return;

  console.log(`\n\x1b[36mWatching.\x1b[0m Every save is pushed through. Ctrl+C to stop.`);

  // fs.watch fires several times for one save on Windows, so coalesce.
  let timer: NodeJS.Timeout | null = null;
  let running = false;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      if (running) return schedule();
      running = true;
      try {
        await syncOnce(job.id, dir, false);
      } catch (e) {
        // A failed sync must never kill the watcher - they would not notice until
        // the notes were already stale, which is exactly when it matters.
        console.error(`\x1b[31msync failed:\x1b[0m ${e instanceof Error ? e.message : e}`);
      } finally {
        running = false;
      }
    }, 800);
  };

  fs.watch(dir, { persistent: true }, (_event, filename) => {
    if (!filename) return schedule();
    if (FILES.some((f) => f.file.toLowerCase() === String(filename).toLowerCase())) schedule();
  });

  await new Promise(() => {});
}

main()
  .catch((e) => {
    console.error(`\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
