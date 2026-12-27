/**
 * Attach interview prep to one job.
 *
 * The standing decks under content/practice/ are the general skill. This is the
 * other half the user asked for: "the notes can be connected with the jobs as well
 * when I needed" - the questions THIS employer is going to ask, drilled in the
 * same runner and shown on the job page.
 *
 *   cd web
 *   npm run practice:add -- --job <id> --file ../applications/<slug>/interview-prep.json
 *   npm run practice:add -- --match "Acme" --file ... --dry-run
 *   npm run practice:add -- --job <id> --deck second-interview --file ../applications/<slug>/second-interview-prep.json
 *   npm run practice:add -- --job <id> \
 *       --prompt "Why do you want to work at Acme?" \
 *       --answer "..." --points "lab automation|biology background|their API"
 *
 * The file takes the same card shape as the content decks - an array of cards,
 * or a whole deck object with a `cards` array:
 *
 *   [{ "kind": "QUESTION", "prompt": "...", "answer": "...",
 *      "keyPoints": ["..."], "pitfalls": ["..."], "notes": "...", "seconds": 60 }]
 *
 * Cards are keyed on the prompt, so running it again after editing the file
 * updates them in place and keeps whatever practice history they have.
 *
 * `--deck <name>` puts the cards in a deck of their own (slug `job-<id>-<name>`)
 * rather than the job's main deck - a second interview is a different
 * conversation with different people, and repeating a first-round question
 * there must not overwrite the first-round card. A deck object's `title`,
 * `blurb`, `icon` and `teaching` are used when the file supplies them.
 *
 * NOTE the division of labour, which is the same one the rest of this repo uses:
 * a CV goes to `doc:add`, a cover letter to `doc:add --kind cover-letter`,
 * anything WRITTEN for the application to `note:add` - and anything they have to
 * SAY out loud comes here.
 */
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { PracticeCardKind, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const args = process.argv.slice(2);

function arg(name: string) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
const dryRun = args.includes("--dry-run");

type CardInput = {
  kind?: string;
  prompt: string;
  context?: string;
  answer: string;
  variants?: string[];
  keyPoints?: string[];
  pitfalls?: string[];
  notes?: string;
  tags?: string[];
  seconds?: number;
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
      status: { not: "ARCHIVED" },
    },
    orderBy: { discoveredAt: "desc" },
    take: 8,
  });
  if (found.length === 0) throw new Error(`Nothing matches "${match}"`);
  if (found.length > 1) {
    console.error(`\n"${match}" matches ${found.length} jobs - pass --job <id>:\n`);
    found.forEach((j) => console.error(`  ${j.id}  ${j.title} - ${j.company}`));
    throw new Error("Ambiguous match");
  }
  return found[0];
}

type DeckInput = { title?: string; blurb?: string; icon?: string; teaching?: string };

function readDeck(): DeckInput {
  const file = arg("file");
  if (!file) return {};
  const parsed = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), file), "utf8"));
  return Array.isArray(parsed) ? {} : parsed;
}

function readCards(): CardInput[] {
  const file = arg("file");
  if (file) {
    const full = path.resolve(process.cwd(), file);
    const parsed = JSON.parse(fs.readFileSync(full, "utf8"));
    const cards: CardInput[] = Array.isArray(parsed) ? parsed : parsed.cards;
    if (!Array.isArray(cards) || cards.length === 0) throw new Error(`No cards in ${file}`);
    return cards;
  }
  const prompt = arg("prompt");
  const answer = arg("answer");
  if (!prompt || !answer) throw new Error("Pass --file <json>, or both --prompt and --answer");
  return [
    {
      kind: arg("kind") ?? "QUESTION",
      prompt,
      answer,
      context: arg("context"),
      keyPoints: arg("points")?.split("|").map((s) => s.trim()).filter(Boolean) ?? [],
      pitfalls: arg("pitfalls")?.split("|").map((s) => s.trim()).filter(Boolean) ?? [],
      notes: arg("notes"),
      seconds: arg("seconds") ? Number(arg("seconds")) : undefined,
    },
  ];
}

async function main() {
  const job = await resolveJob();
  const cards = readCards();

  for (const c of cards) {
    if (!c.prompt || !c.answer) throw new Error("Every card needs a prompt and an answer");
    if (/[–—]/.test(`${c.prompt}${c.answer}${c.notes ?? ""}`)) {
      throw new Error(`en/em dash in "${c.prompt.slice(0, 40)}" - use a plain hyphen`);
    }
  }

  const deckName = arg("deck");
  if (deckName && !/^[a-z0-9-]+$/.test(deckName)) throw new Error("--deck takes lower-case letters, digits and hyphens");
  const slug = deckName ? `job-${job.id}-${deckName}` : `job-${job.id}`;
  const fromFile = readDeck();
  const title = arg("title") ?? fromFile.title ?? `${job.company || "This role"} - interview prep`;
  const blurb = fromFile.blurb ?? `Written for ${job.title} at ${job.company}.`;
  const teaching = fromFile.teaching ?? null;
  const icon = fromFile.icon ?? "Briefcase";

  console.log(`\n\x1b[1mInterview prep\x1b[0m`);
  console.log(`  job       ${job.title} - ${job.company}`);
  console.log(`  deck      ${title}`);
  console.log(`  cards     ${cards.length}${dryRun ? "  \x1b[2m(dry run)\x1b[0m" : ""}\n`);
  cards.forEach((c) => console.log(`    \x1b[2m-\x1b[0m ${c.prompt.slice(0, 88)}`));

  if (dryRun) {
    console.log(`\n  \x1b[2mnothing written - drop --dry-run to apply\x1b[0m\n`);
    return;
  }

  const deck = await prisma.practiceDeck.upsert({
    where: { slug },
    create: {
      slug,
      track: "INTERVIEW",
      title,
      blurb,
      teaching,
      icon,
      order: 100,
      jobId: job.id,
    },
    update: { title, jobId: job.id, ...(deckName ? { blurb, teaching, icon } : {}) },
  });

  const start = await prisma.practiceCard.count({ where: { deckId: deck.id } });
  let added = 0;

  for (const [i, card] of cards.entries()) {
    const sourceKey = createHash("sha1").update(card.prompt.trim()).digest("hex").slice(0, 12);
    const data = {
      kind: (card.kind as PracticeCardKind) ?? PracticeCardKind.QUESTION,
      order: start + i,
      prompt: card.prompt,
      context: card.context ?? null,
      answer: card.answer,
      variants: card.variants ?? [],
      keyPoints: card.keyPoints ?? [],
      pitfalls: card.pitfalls ?? [],
      notes: card.notes ?? null,
      tags: card.tags ?? [],
      seconds: card.seconds ?? null,
      jobId: job.id,
      archived: false,
    };
    const existing = await prisma.practiceCard.findUnique({
      where: { deckId_sourceKey: { deckId: deck.id, sourceKey } },
      select: { id: true },
    });
    await prisma.practiceCard.upsert({
      where: { deckId_sourceKey: { deckId: deck.id, sourceKey } },
      create: { deckId: deck.id, sourceKey, ...data },
      update: { ...data, order: existing ? undefined : start + i },
    });
    if (!existing) added++;
  }

  await prisma.activity.create({
    data: {
      jobId: job.id,
      type: "NOTE_EDITED",
      message: `Interview prep: ${cards.length} card${cards.length === 1 ? "" : "s"} added to practice`,
      meta: { deck: slug },
    },
  });

  console.log(
    `\n  \x1b[32mdone\x1b[0m  ${added} added, ${cards.length - added} updated` +
      `\n  \x1b[2mpractise at /practice/interview/${slug}\x1b[0m\n`,
  );
}

main()
  .catch((e) => {
    console.error(`\n\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
