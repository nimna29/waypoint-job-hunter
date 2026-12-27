/**
 * Attach generated application text (CV profile paragraph, tailored CV, cover
 * letter) to a job so it appears in the app with a copy button.
 *
 *   cd web
 *   npm run doc:add -- --job <jobId> --kind cover-letter \
 *       --title "Cover letter - Graduate Software Engineer @ Acme" \
 *       --file ../applications/acme-grad-swe/cover-letter.md
 *
 * `--kind` is one of: profile-paragraph | cv | cover-letter
 * Re-running with the same job + kind supersedes it and bumps the version.
 *
 * A job can also be addressed by a unique fragment of its title or company:
 *   --match "Acme"
 */
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const args = process.argv.slice(2);

function arg(name: string) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

const KINDS = ["profile-paragraph", "cv", "cover-letter"] as const;
const DEFAULT_TITLES: Record<string, string> = {
  "profile-paragraph": "CV profile paragraph",
  cv: "Tailored CV",
  "cover-letter": "Cover letter",
};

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
  const kind = arg("kind");
  if (!kind || !KINDS.includes(kind as (typeof KINDS)[number])) {
    throw new Error(`--kind must be one of: ${KINDS.join(", ")}`);
  }

  const file = arg("file");
  const inlineText = arg("text");
  if (!file && !inlineText) throw new Error("Pass --file <path> or --text <string>");

  const content = file
    ? fs.readFileSync(path.resolve(file), "utf8")
    : (inlineText as string);

  const job = await resolveJob();
  const title =
    arg("title") ?? `${DEFAULT_TITLES[kind]} - ${job.title} @ ${job.company}`;

  const previous = await prisma.document.findFirst({
    where: { jobId: job.id, kind },
    orderBy: { version: "desc" },
  });

  const doc = previous
    ? await prisma.document.update({
        where: { id: previous.id },
        data: { title, content, path: file ?? null, version: previous.version + 1 },
      })
    : await prisma.document.create({
        data: { jobId: job.id, kind, title, content, path: file ?? null },
      });

  await prisma.activity.create({
    data: {
      jobId: job.id,
      type: "DOCUMENT_GENERATED",
      message: `${DEFAULT_TITLES[kind]} ${previous ? `updated (v${doc.version})` : "generated"}`,
      meta: { kind },
    },
  });

  const words = content.trim().split(/\s+/).filter(Boolean).length;
  console.log(
    `\x1b[32m${previous ? "Updated" : "Added"}\x1b[0m ${DEFAULT_TITLES[kind]} (v${doc.version}, ${words} words)`,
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
