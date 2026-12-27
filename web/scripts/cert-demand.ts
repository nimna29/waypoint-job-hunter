/**
 * Count which certificates UK employers actually ask for.
 *
 *   cd web
 *   npm run cert:demand                  # scan everything, write the counts
 *   npm run cert:demand -- --report-only # print the table, write nothing
 *   npm run cert:demand -- --db-only     # only the app's own jobs
 *   npm run cert:demand -- --top 30
 *
 * The question, 18 September 2026, was not
 * "which certificate is respected" - every list online answers that and they
 * all disagree - but "search the job descriptions and find what kind of
 * certification they are mostly looking for". That is answerable from adverts
 * this repo already holds, and it costs nothing:
 *
 *   1. the app's own Job rows, with their category and a link back to the job;
 *   2. every description-bearing record in data/sources, which is the LinkedIn
 *      and Glassdoor harvest already paid for in earlier Apify runs.
 *
 * The matching is deterministic string matching over the aliases written in
 * content/certifications/*.json - the same discipline as the ATS simulator, so
 * the number means the market moved rather than that a model was asked twice.
 * A certificate with a missing alias looks unwanted when it is not, so the
 * aliases are part of the content file and reviewed with it.
 */
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import {
  buildMatchers,
  classifyTitle,
  demandShare,
  scanAdverts,
  type Advert,
  type CertTrack,
  type CertTrackFile,
} from "../src/lib/certs/scan";
import { DATA_ROOT, SOURCES_DIR } from "../src/lib/paths";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const reportOnly = args.includes("--report-only") || args.includes("--dry-run");
const dbOnly = args.includes("--db-only");
const topN = args.includes("--top") ? Number(args[args.indexOf("--top") + 1]) || 40 : 40;

const CONTENT_ROOT = path.join(DATA_ROOT, "content", "certifications");
const SOURCES_ROOT = SOURCES_DIR;
const REPORT_ROOT = path.join(DATA_ROOT, "data", "certs");

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;

/** The job categories the app already assigns map onto the plan's tracks. */
const CATEGORY_TO_TRACK: Record<string, CertTrack> = {
  IT_SUPPORT: "IT_SUPPORT",
  SOFTWARE_ENGINEERING: "SOFTWARE_CLOUD",
  DEVOPS_CLOUD: "SOFTWARE_CLOUD",
  DATA_AI: "AI_DATA",
  SECURITY: "CYBER",
  OTHER: "OTHER",
};

function readContent(): CertTrackFile[] {
  return fs
    .readdirSync(CONTENT_ROOT)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(CONTENT_ROOT, f), "utf8")) as CertTrackFile);
}

/**
 * Every harvested advert on disk, deduplicated.
 *
 * The files were written by different connectors over several weeks and none
 * of them agree on field names, so the shape is sniffed rather than declared.
 * Records shorter than a few hundred characters are dropped: a truncated
 * description cannot say whether an employer wanted Security+ or simply ran
 * out of room.
 */
function readHarvest(): Advert[] {
  if (!fs.existsSync(SOURCES_ROOT)) return [];
  const seen = new Set<string>();
  const out: Advert[] = [];

  for (const file of fs.readdirSync(SOURCES_ROOT)) {
    if (!file.endsWith(".json") || file.startsWith(".")) continue;
    /* Harvests for the Other-jobs side (presets named other-*) are warehouse
       and workshop adverts. The plan is for the IT career, and counting them
       would only swell the denominator every percentage is taken from. */
    if (/^[a-z]+-(?:my-)?other-/.test(file)) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(path.join(SOURCES_ROOT, file), "utf8"));
    } catch {
      continue; // a half-written harvest file is not worth failing a scan over
    }
    const rows = Array.isArray(parsed)
      ? parsed
      : ((parsed as Record<string, unknown>)?.jobs as unknown[]) ??
        ((parsed as Record<string, unknown>)?.results as unknown[]) ??
        ((parsed as Record<string, unknown>)?.items as unknown[]) ??
        [];
    if (!Array.isArray(rows)) continue;

    for (const raw of rows) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, string | undefined>;
      const text = r.jobDescription || r.description_text || r.description || r.fullDescription || "";
      if (typeof text !== "string" || text.length < 300) continue;
      const title = r.jobTitle || r.title || r.normalizedTitle || "";
      const company = r.companyName || r.company || "";
      const key = `${r.jobUrl || r.applyUrl || r.url || ""}|${title}|${company}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, title, company, text });
    }
  }
  return out;
}

async function readBoard(): Promise<Advert[]> {
  const jobs = await prisma.job.findMany({
    // The IT side only - see readHarvest for why the Other side is left out.
    where: { description: { not: null }, track: "IT" },
    select: { id: true, title: true, company: true, description: true, category: true },
  });
  return jobs
    .filter((j) => (j.description ?? "").length >= 300)
    .map((j) => ({
      key: `board:${j.id}`,
      title: j.title,
      company: j.company,
      text: j.description ?? "",
      track: CATEGORY_TO_TRACK[j.category] ?? classifyTitle(j.title),
      jobId: j.id,
    }));
}

/** The sentence an advert used, so a count can be checked rather than believed. */
function snippetFor(text: string, patterns: RegExp[]) {
  for (const re of patterns) {
    const m = re.exec(text);
    if (!m || m.index === undefined) continue;
    const start = Math.max(0, m.index - 120);
    return text.slice(start, Math.min(text.length, m.index + 160)).replace(/\s+/g, " ").trim();
  }
  return null;
}

async function main() {
  const files = readContent();
  const certs = files.flatMap((f) => f.certs);
  const matchers = buildMatchers(certs);

  const board = await readBoard();
  const harvest = dbOnly ? [] : readHarvest();
  const adverts = [...board, ...harvest];

  console.log(
    `\n${bold("Certification demand")} ${dim(
      `${adverts.length} adverts - ${board.length} on the board, ${harvest.length} harvested`,
    )}`,
  );

  const counts = scanAdverts(adverts, matchers);
  const byName = new Map(certs.map((c) => [c.slug, c]));

  console.log("");
  console.log(
    dim("  adverts  share   IT   dev   AI  cyber  certificate"),
  );
  for (const c of counts.slice(0, topN)) {
    if (!c.adverts) continue;
    const cert = byName.get(c.slug)!;
    const share = demandShare(c.adverts, adverts.length);
    const row =
      `  ${String(c.adverts).padStart(7)}  ${(share + "%").padStart(5)}  ` +
      `${String(c.byTrack.IT_SUPPORT).padStart(3)}  ${String(c.byTrack.SOFTWARE_CLOUD).padStart(4)}  ` +
      `${String(c.byTrack.AI_DATA).padStart(3)}  ${String(c.byTrack.CYBER).padStart(5)}  ` +
      `${cert.name}${cert.code ? dim(` (${cert.code})`) : ""}`;
    console.log(row);
  }

  const silent = counts.filter((c) => !c.adverts).map((c) => byName.get(c.slug)!.name);
  if (silent.length) {
    console.log(`\n${dim("Never asked for in this corpus:")} ${silent.join(", ")}`);
    console.log(dim("That is a finding, not a bug - check the aliases before concluding anything."));
  }

  /* The report file is the durable half. The database holds the current
     numbers; this keeps the history, so a sweep in six months can be compared
     with this one instead of replacing it. */
  if (!reportOnly) {
    fs.mkdirSync(REPORT_ROOT, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 10);
    const reportPath = path.join(REPORT_ROOT, `demand-${stamp}.json`);
    fs.writeFileSync(
      reportPath,
      JSON.stringify(
        {
          scannedAt: new Date().toISOString(),
          corpus: { total: adverts.length, board: board.length, harvested: harvest.length },
          counts,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(`\n${green("wrote")} ${path.relative(process.cwd(), reportPath)}`);
  }

  if (reportOnly) {
    console.log(dim("\nreport only - nothing written to the database"));
    return;
  }

  /* Write the counts onto the certificates, and the board's own mentions as
     rows they can click through to. Mentions are rebuilt rather than merged: an
     advert that no longer names a certificate should stop being evidence. */
  let written = 0;
  for (const c of counts) {
    const cert = await prisma.certification.findUnique({ where: { slug: c.slug }, select: { id: true } });
    if (!cert) continue; // in the content files, not yet seeded

    await prisma.certification.update({
      where: { id: cert.id },
      data: {
        demandAdverts: c.adverts,
        demandCorpus: adverts.length,
        demandByTrack: c.byTrack,
        demandSamples: c.samples,
        demandCheckedAt: new Date(),
      },
    });

    await prisma.certMention.deleteMany({ where: { certificationId: cert.id } });
    if (c.jobIds.length) {
      const matcher = matchers.find((m) => m.slug === c.slug)!;
      const jobs = await prisma.job.findMany({
        where: { id: { in: c.jobIds } },
        select: { id: true, description: true },
      });
      await prisma.certMention.createMany({
        data: jobs.map((j) => ({
          certificationId: cert.id,
          jobId: j.id,
          snippet: snippetFor(j.description ?? "", matcher.patterns),
        })),
        skipDuplicates: true,
      });
    }
    written += 1;
  }

  console.log(`${green("updated")} ${written} certificates with demand counts`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
