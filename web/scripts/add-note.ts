/**
 * Append written work to a job's NOTES - the Notion-style editor on the job page.
 *
 * The request, 2026-09-02:
 *   "Answer need to be added into the my notes, whenever I asked something else
 *    for the job other than cv, or letter, like answer for question, it needed
 *    to be added into the my notes."
 *
 * So: a CV goes to `doc:add --kind cv`, a cover letter to `--kind cover-letter`,
 * and EVERYTHING ELSE written for an application - screening answers, competency
 * answers, "why this company", salary wording, a message for a contact form,
 * interview prep - comes here.
 *
 *   cd web
 *   npm run note:add -- --job <jobId> --file ../applications/<slug>/application-answers.md
 *   npm run note:add -- --job <jobId> --title "Screening answers" --text "..."
 *   npm run note:add -- --match "Acme" --file ... --dry-run
 *
 * It APPENDS by default, under a horizontal rule, so notes they have written themselves
 * are never overwritten. `--replace` replaces the whole note and asks for
 * `--force` before it will do it.
 *
 * The markdown subset understood here matches what the editor supports
 * (StarterKit + Link + TaskList): #/##/### headings, - and * bullets, 1. ordered
 * lists, - [ ] task items, > quotes, ``` fences, --- rules, tables (flattened to
 * lines), **bold**, *italic*, `code`, and bare or [text](url) links.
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

/* -------------------------------------------------------------------------- */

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

async function main() {
  const file = arg("file");
  const inlineText = arg("text");
  if (!file && !inlineText) throw new Error("Pass --file <path> or --text <string>");

  const raw = file ? fs.readFileSync(path.resolve(file), "utf8") : (inlineText as string);
  const job = await resolveJob();

  const title = arg("title");
  const stamp = new Date().toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const added: Node[] = [];
  if (title) added.push({ type: "heading", attrs: { level: 2 }, content: inline(title) });
  added.push(...markdownToTiptap(raw));
  added.push(para(`Added ${stamp}.`));

  const replace = flag("replace");
  const existing = (job.notesJson as { type?: string; content?: Node[] } | null) ?? null;
  const existingContent = Array.isArray(existing?.content) ? existing!.content! : [];

  if (replace && existingContent.length > 0 && !flag("force")) {
    throw new Error(
      `--replace would discard ${existingContent.length} existing block(s) of notes on this job. ` +
        `Pass --force if that is really what you want, or drop --replace to append.`,
    );
  }

  const content: Node[] = replace
    ? added
    : existingContent.length > 0
      ? [...existingContent, { type: "horizontalRule" }, ...added]
      : added;

  const doc = { type: "doc", content };
  const text = tiptapToText(doc);

  if (flag("dry-run")) {
    console.log(`\x1b[33mDry run - nothing written.\x1b[0m`);
    console.log(`  ${job.title} @ ${job.company}`);
    console.log(`  ${replace ? "replace" : "append"}: ${added.length} block(s), ${text.length} chars total`);
    console.log("\n" + text.slice(0, 600) + (text.length > 600 ? "\n..." : ""));
    return;
  }

  await prisma.job.update({
    where: { id: job.id },
    data: { notesJson: doc as unknown as Prisma.InputJsonObject, notesText: text },
  });

  await prisma.activity.create({
    data: {
      jobId: job.id,
      type: "NOTE_EDITED",
      message: title
        ? `Note added: ${title}`
        : `Note ${replace ? "replaced" : "appended"} (${added.length} blocks)`,
      meta: { source: file ?? "inline", replace },
    },
  });

  console.log(
    `\x1b[32m${replace ? "Replaced" : "Appended to"}\x1b[0m notes (${added.length} blocks, ${text.length} chars total)`,
  );
  console.log(`  ${job.title} @ ${job.company}`);
  console.log(`  http://localhost:37370/jobs/${job.id}`);
}

main()
  .catch((e) => {
    console.error(`\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
