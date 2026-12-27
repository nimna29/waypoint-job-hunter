/**
 * Link a whole practice deck to a job, and pin or unpin a deck.
 *
 * The other half of `practice:add`. That one WRITES a deck for a job; this one
 * puts an EXISTING deck - "Phone screens and video calls", "The awkward ones" -
 * on a job's page, exactly as "Link a deck" does in the app. Its cards then
 * join that job's "Drill all". Added 2026-11-10; decks, not single cards, at
 * their request: "when linking to the job post, not individual cards, the main
 * one need to be link".
 *
 *   cd web
 *   npm run practice:link -- --job <id> --deck phone-and-video-screens
 *   npm run practice:link -- --job <id> --deck hard-questions --unlink
 *   npm run practice:link -- --deck job-<id>-ta-screen --pin       # pin to the top of its tab
 *   npm run practice:link -- --deck job-<id>-ta-screen --unpin
 *   npm run practice:link -- --job <id> --list                     # every deck on the job
 *   ... --dry-run
 *
 * `--deck` takes the deck's slug, or a case-insensitive piece of its title that
 * picks exactly one deck.
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const has = (name: string) => args.includes(`--${name}`);
const dryRun = has("dry-run");

async function findDeck(ref: string) {
  const bySlug = await prisma.practiceDeck.findUnique({ where: { slug: ref } });
  if (bySlug) return bySlug;
  const hits = await prisma.practiceDeck.findMany({
    where: { title: { contains: ref, mode: "insensitive" } },
    orderBy: { title: "asc" },
  });
  if (hits.length !== 1) {
    if (hits.length > 1) {
      console.error(`\n"${ref}" matches ${hits.length} decks:`);
      hits.forEach((d) => console.error(`  ${d.slug.padEnd(48)} ${d.title}`));
    }
    throw new Error(hits.length === 0 ? `No deck with slug or title "${ref}"` : "Ambiguous - use the slug");
  }
  return hits[0];
}

async function list(jobId: string) {
  const decks = await prisma.practiceDeck.findMany({
    where: { OR: [{ jobId }, { jobLinks: { some: { jobId } } }] },
    orderBy: [{ order: "asc" }, { title: "asc" }],
    include: { _count: { select: { cards: { where: { archived: false } } } } },
  });
  console.log(`\n${decks.length} deck${decks.length === 1 ? "" : "s"} on this job:\n`);
  for (const d of decks) {
    const how = d.jobId === jobId ? "written " : "linked  ";
    const pin = d.pinnedAt ? "\x1b[33mpinned\x1b[0m " : "       ";
    console.log(`  ${pin}${how}${d.slug.padEnd(48)} ${String(d._count.cards).padStart(3)} cards  ${d.title}`);
  }
  console.log();
}

async function main() {
  const jobId = arg("job");
  if (jobId) {
    const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true } });
    if (!job) throw new Error(`No job with id ${jobId}`);
  }
  if (has("list")) {
    if (!jobId) throw new Error("--list needs --job <id>");
    return list(jobId);
  }

  const ref = arg("deck");
  if (!ref) throw new Error("Pass --deck <slug or title>");
  const deck = await findDeck(ref);
  const pin = has("pin") ? true : has("unpin") ? false : undefined;
  const unlink = has("unlink");
  if (!jobId && pin === undefined) throw new Error("Nothing to do: pass --job <id>, --pin or --unpin");

  console.log(`\n  deck   ${deck.slug}  -  ${deck.title}`);
  if (jobId) console.log(`  ${unlink ? "unlink" : "link  "} ${jobId}`);
  if (pin !== undefined) console.log(`  ${pin ? "pin" : "unpin"}`);
  if (jobId && deck.jobId === jobId) {
    console.log(`  \x1b[2mthis deck was written for that job - it is on its page already\x1b[0m`);
  }
  if (dryRun) {
    console.log(`\n  \x1b[2mdry run - nothing written\x1b[0m\n`);
    return;
  }

  if (jobId && unlink) {
    await prisma.practiceDeckJob.deleteMany({ where: { deckId: deck.id, jobId } });
  } else if (jobId && deck.jobId !== jobId) {
    const exists = await prisma.practiceDeckJob.findUnique({
      where: { deckId_jobId: { deckId: deck.id, jobId } },
    });
    if (!exists) {
      await prisma.practiceDeckJob.create({ data: { deckId: deck.id, jobId } });
      await prisma.activity.create({
        data: {
          jobId,
          type: "NOTE_EDITED",
          message: `Interview deck linked: ${deck.title}`,
          meta: { deckId: deck.id },
        },
      });
    }
  }
  if (pin !== undefined) {
    await prisma.practiceDeck.update({
      where: { id: deck.id },
      data: { pinnedAt: pin ? new Date() : null },
    });
  }
  console.log(`  \x1b[32mdone\x1b[0m\n`);
}

main()
  .catch((e) => {
    console.error(`\n\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
