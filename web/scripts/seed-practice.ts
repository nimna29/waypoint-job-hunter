/**
 * Load the speaking-practice content into the database.
 *
 *   cd web
 *   npm run practice:seed              # load / refresh everything
 *   npm run practice:seed -- --dry-run # say what would change, write nothing
 *   npm run practice:seed -- --deck telephone
 *
 * The content lives in `content/practice/<track>/*.json` and is version
 * controlled, exactly like the CV recipes and the profile files. The database
 * holds one thing the files cannot: how well the user actually knows each card.
 *
 * So this is an UPSERT and never a reload. A card is identified by its deck and
 * its `sourceKey` (the slug in the file, or a hash of the prompt), which means an
 * edit to the wording of an answer updates the card in place and leaves its
 * practice history attached. A card removed from the file is ARCHIVED rather
 * than deleted, for the same reason - deleting it would cascade its progress
 * away, and that history is the only thing here that cannot be regenerated.
 */
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { PracticeCardKind, PracticeTrack, PrismaClient } from "@prisma/client";
import { DATA_ROOT } from "../src/lib/paths";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const only = args[args.indexOf("--deck") + 1];
const wantsDeck = args.includes("--deck") ? only : undefined;

const CONTENT_ROOT = path.join(DATA_ROOT, "content", "practice");

const KINDS = new Set(Object.values(PracticeCardKind));
const TRACKS = new Set(Object.values(PracticeTrack));

type CardFile = {
  key?: string;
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

type DeckFile = {
  slug: string;
  track: string;
  title: string;
  blurb?: string;
  icon?: string;
  order?: number;
  teaching?: string;
  cards: CardFile[];
};

/* -------------------------------------------------------------- validation */

/**
 * A content file with a typo in it should fail loudly here rather than produce
 * a card that is silently wrong on the screen an hour before an interview.
 */
function validate(file: string, deck: unknown): DeckFile {
  const d = deck as DeckFile;
  const fail = (msg: string) => {
    throw new Error(`${path.basename(file)}: ${msg}`);
  };
  if (!d.slug) fail("no slug");
  if (!TRACKS.has(d.track as PracticeTrack)) fail(`track must be INTERVIEW or GENERAL, got ${d.track}`);
  if (!d.title) fail("no title");
  if (!Array.isArray(d.cards) || d.cards.length === 0) fail("no cards");

  d.cards.forEach((c, i) => {
    if (!c.prompt) fail(`card ${i + 1} has no prompt`);
    if (!c.answer) fail(`card ${i + 1} (${c.prompt.slice(0, 40)}) has no answer`);
    if (c.kind && !KINDS.has(c.kind as PracticeCardKind)) fail(`card ${i + 1} has unknown kind ${c.kind}`);
  });

  /* The house rule, enforced rather than trusted: no em or en dashes anywhere,
     in the app or out of it. A dash that reaches a card gets rehearsed aloud. */
  const dashes: string[] = [];
  const scan = (label: string, text: string | undefined) => {
    if (text && /[–—]/.test(text)) dashes.push(label);
  };
  scan("teaching", d.teaching);
  d.cards.forEach((c, i) => {
    scan(`card ${i + 1} prompt`, c.prompt);
    scan(`card ${i + 1} answer`, c.answer);
    scan(`card ${i + 1} notes`, c.notes);
  });
  if (dashes.length) fail(`en/em dash found in ${dashes.join(", ")} - use a plain hyphen`);

  return d;
}

function keyFor(card: CardFile): string {
  return card.key ?? createHash("sha1").update(card.prompt.trim()).digest("hex").slice(0, 12);
}

/* -------------------------------------------------------------------- main */

async function main() {
  if (!fs.existsSync(CONTENT_ROOT)) throw new Error(`No content at ${CONTENT_ROOT}`);

  const files = fs
    .readdirSync(CONTENT_ROOT)
    .flatMap((dir) => {
      const full = path.join(CONTENT_ROOT, dir);
      if (!fs.statSync(full).isDirectory()) return [];
      return fs
        .readdirSync(full)
        .filter((f) => f.endsWith(".json"))
        .map((f) => path.join(full, f));
    })
    .sort();

  if (files.length === 0) throw new Error(`No .json files under ${CONTENT_ROOT}`);

  console.log(`\x1b[1mPractice content\x1b[0m`);
  console.log(`  source    ${CONTENT_ROOT}`);
  console.log(`  files     ${files.length}${dryRun ? "  \x1b[2m(dry run)\x1b[0m" : ""}\n`);

  let decksTouched = 0;
  let added = 0;
  let updated = 0;
  let archived = 0;

  for (const file of files) {
    const deck = validate(file, JSON.parse(fs.readFileSync(file, "utf8")));
    if (wantsDeck && deck.slug !== wantsDeck) continue;
    decksTouched++;

    const track = deck.track as PracticeTrack;
    const deckData = {
      track,
      title: deck.title,
      blurb: deck.blurb ?? "",
      icon: deck.icon ?? "MessageSquare",
      order: deck.order ?? 0,
      teaching: deck.teaching ?? null,
    };

    const existing = await prisma.practiceDeck.findUnique({
      where: { slug: deck.slug },
      include: { cards: true },
    });

    if (dryRun) {
      const keys = new Set(deck.cards.map(keyFor));
      const live = existing?.cards ?? [];
      const stale = live.filter((c) => c.sourceKey && !keys.has(c.sourceKey) && !c.archived);
      const fresh = deck.cards.filter((c) => !live.some((l) => l.sourceKey === keyFor(c)));
      added += fresh.length;
      updated += deck.cards.length - fresh.length;
      archived += stale.length;
      console.log(
        `  ${existing ? "\x1b[2mupdate\x1b[0m" : "\x1b[32mnew   \x1b[0m"}    ${deck.slug.padEnd(24)} ${deck.cards.length} cards` +
          (fresh.length ? `  +${fresh.length} new` : "") +
          (stale.length ? `  -${stale.length} archived` : ""),
      );
      continue;
    }

    const row = await prisma.practiceDeck.upsert({
      where: { slug: deck.slug },
      create: { slug: deck.slug, ...deckData },
      update: deckData,
    });

    const keys: string[] = [];
    for (const [i, card] of deck.cards.entries()) {
      const sourceKey = keyFor(card);
      keys.push(sourceKey);
      const data = {
        kind: (card.kind as PracticeCardKind) ?? PracticeCardKind.QUESTION,
        order: i,
        prompt: card.prompt,
        context: card.context ?? null,
        answer: card.answer,
        variants: card.variants ?? [],
        keyPoints: card.keyPoints ?? [],
        pitfalls: card.pitfalls ?? [],
        notes: card.notes ?? null,
        tags: card.tags ?? [],
        seconds: card.seconds ?? null,
        archived: false,
      };
      const before = await prisma.practiceCard.findUnique({
        where: { deckId_sourceKey: { deckId: row.id, sourceKey } },
        select: { id: true },
      });
      await prisma.practiceCard.upsert({
        where: { deckId_sourceKey: { deckId: row.id, sourceKey } },
        create: { deckId: row.id, sourceKey, ...data },
        update: data,
      });
      before ? updated++ : added++;
    }

    /* Gone from the file: archive, never delete. The progress row hanging off a
       card is a record of work they have actually done. */
    const stale = await prisma.practiceCard.updateMany({
      where: { deckId: row.id, archived: false, sourceKey: { notIn: keys } },
      data: { archived: true },
    });
    archived += stale.count;

    console.log(`  \x1b[32mok\x1b[0m        ${deck.slug.padEnd(24)} ${deck.cards.length} cards`);
  }

  console.log(
    `\n  ${decksTouched} decks, \x1b[32m${added} added\x1b[0m, ${updated} updated` +
      (archived ? `, \x1b[33m${archived} archived\x1b[0m` : ""),
  );
  if (dryRun) console.log(`  \x1b[2mnothing written - drop --dry-run to apply\x1b[0m`);

  if (!dryRun) {
    const counts = await prisma.practiceCard.groupBy({
      by: ["deckId"],
      where: { archived: false },
      _count: true,
    });
    console.log(`  ${counts.reduce((n, c) => n + c._count, 0)} cards live in ${counts.length} decks\n`);
  }
}

main()
  .catch((e) => {
    console.error(`\n\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
