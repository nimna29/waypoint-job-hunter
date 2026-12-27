/**
 * Load the certification plan into the database.
 *
 *   cd web
 *   npm run cert:seed                # load / refresh the catalogue
 *   npm run cert:seed -- --dry-run   # say what would change, write nothing
 *   npm run cert:seed -- --track FREE
 *
 * The plan lives in content/certifications/*.json, version controlled like the
 * practice decks and the CV recipes. The database holds the one thing the files
 * cannot: where the user actually is with each one - studying, booked, passed, what
 * they paid, and their own notes underneath.
 *
 * So this is an UPSERT on the slug, and it writes only the catalogue half.
 * Status, dates, cost paid, hours and notes are never touched, because a
 * re-seed after an edit to the wording must not quietly reset the fact that they
 * has booked an exam. A certificate deleted from a file is ARCHIVED, never
 * deleted, for the same reason.
 */
import fs from "fs";
import path from "path";
import { CertLevel, CertPhase, CertTrack, PrismaClient } from "@prisma/client";
import type { CertTrackFile } from "../src/lib/certs/scan";
import { DATA_ROOT } from "../src/lib/paths";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const wantsTrack = args.includes("--track") ? args[args.indexOf("--track") + 1] : undefined;

const CONTENT_ROOT = path.join(DATA_ROOT, "content", "certifications");

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const amber = (s: string) => `\x1b[33m${s}\x1b[0m`;

const TRACKS = new Set(Object.values(CertTrack));
const PHASES = new Set(Object.values(CertPhase));
const LEVELS = new Set(Object.values(CertLevel));

function readFiles(): CertTrackFile[] {
  if (!fs.existsSync(CONTENT_ROOT)) {
    throw new Error(`No content at ${CONTENT_ROOT}`);
  }
  return fs
    .readdirSync(CONTENT_ROOT)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const parsed = JSON.parse(fs.readFileSync(path.join(CONTENT_ROOT, f), "utf8")) as CertTrackFile;
      if (!TRACKS.has(parsed.track as CertTrack)) throw new Error(`${f}: unknown track ${parsed.track}`);
      return parsed;
    })
    .filter((f) => !wantsTrack || f.track === wantsTrack);
}

async function main() {
  const files = readFiles();
  const seen = new Set<string>();
  let created = 0;
  let updated = 0;

  for (const file of files) {
    console.log(`\n${bold(file.title)} ${dim(`${file.track} - ${file.certs.length} certificates`)}`);

    for (let i = 0; i < file.certs.length; i += 1) {
      const c = file.certs[i];
      seen.add(c.slug);

      if (!PHASES.has(c.phase as CertPhase)) throw new Error(`${c.slug}: unknown phase ${c.phase}`);
      if (!LEVELS.has(c.level as CertLevel)) throw new Error(`${c.slug}: unknown level ${c.level}`);

      /* The catalogue half, and only the catalogue half. */
      const catalogue = {
        name: c.name,
        code: c.code ?? null,
        provider: c.provider ?? "",
        aliases: c.aliases ?? [],
        track: file.track as CertTrack,
        phase: c.phase as CertPhase,
        level: c.level as CertLevel,
        costGbp: c.costGbp ?? null,
        costNote: c.costNote ?? null,
        freeRoute: c.freeRoute ?? null,
        examFormat: c.examFormat ?? null,
        studyHours: c.studyHours ?? null,
        validityYears: c.validityYears ?? null,
        url: c.url ?? null,
        whatItProves: c.whatItProves ?? null,
        whyHim: c.whyHim ?? null,
        bridge: c.bridge ?? null,
        watchOuts: c.watchOuts ?? null,
        tags: c.tags ?? [],
        order: i,
        demandCountable: c.demandCountable !== false,
        fromFile: true,
        archived: false,
      };

      const existing = await prisma.certification.findUnique({
        where: { slug: c.slug },
        select: { id: true, name: true, status: true },
      });

      if (dryRun) {
        console.log(`  ${existing ? dim("update") : green("create")}  ${c.name}`);
        continue;
      }

      if (existing) {
        await prisma.certification.update({ where: { slug: c.slug }, data: catalogue });
        updated += 1;
      } else {
        await prisma.certification.create({ data: { slug: c.slug, ...catalogue } });
        created += 1;
      }
      console.log(`  ${existing ? dim("updated") : green("created")} ${c.name}`);
    }
  }

  /* Anything that used to come from a file and no longer appears in one. Their
     own hand-added certificates (fromFile: false) are left alone. */
  if (!wantsTrack) {
    const orphans = await prisma.certification.findMany({
      where: { fromFile: true, archived: false, slug: { notIn: [...seen] } },
      select: { slug: true, name: true, status: true },
    });
    for (const o of orphans) {
      console.log(`\n${amber("archived")} ${o.name} ${dim("- gone from the content files")}`);
      if (!dryRun) await prisma.certification.update({ where: { slug: o.slug }, data: { archived: true } });
    }
  }

  console.log(
    `\n${dryRun ? dim("dry run - nothing written") : `${green(String(created))} created, ${updated} updated`}`,
  );
  if (!dryRun) console.log(dim("Now run: npm run cert:demand"));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
