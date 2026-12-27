/**
 * Dump the current database to markdown so Claude Code can read the whole board
 * in one file without querying Postgres.
 *
 *   cd web
 *   npm run jobs:export                  -> ../data/board.md
 *   npm run jobs:export -- --status APPLIED
 */
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { getHome, homeBucketMeta } from "../src/lib/home";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const statusArg = args[args.indexOf("--status") + 1];
const outPath = path.resolve(args.find((a) => a.endsWith(".md")) ?? "../data/board.md");

function row(j: {
  fitScore: number | null; title: string; company: string; location: string;
  workMode: string; employmentType: string; postedAt: Date | null; status: string;
  applyUrl: string | null; id: string;
}) {
  const fit = j.fitScore == null ? "-" : j.fitScore.toFixed(1);
  const posted = j.postedAt ? j.postedAt.toISOString().slice(0, 10) : "-";
  const titleCell = j.applyUrl ? `[${j.title}](${j.applyUrl})` : j.title;
  return `| ${fit} | ${titleCell} | ${j.company} | ${j.location} | ${j.workMode} | ${j.employmentType} | ${posted} | ${j.status} | \`${j.id}\` |`;
}

async function main() {
  const jobs = await prisma.job.findMany({
    where: statusArg && args.includes("--status") ? { status: statusArg as never } : {},
    orderBy: [{ fitScore: { sort: "desc", nulls: "last" } }],
  });

  const lines: string[] = [
    `# Job Board - exported ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
    "",
    `${jobs.length} job${jobs.length === 1 ? "" : "s"} tracked.`,
    "",
  ];

  /* The IT side by bucket, as it always was, then the Other side as one more
     section - it is a separate board in the app and reads as one here. */
  const meta = homeBucketMeta(await getHome(prisma));
  const sections = [
    ...(["SCOTLAND", "UK", "INTERNATIONAL_REMOTE"] as const).map((bucket) => ({
      label: meta[bucket].short,
      rows: jobs.filter((j) => j.track === "IT" && j.bucket === bucket),
    })),
    { label: "Other jobs - warehouse, production, workshop", rows: jobs.filter((j) => j.track === "OTHER") },
    { label: "Jobs Abroad - skilled migration routes", rows: jobs.filter((j) => j.track === "ABROAD") },
  ];

  for (const { label, rows } of sections) {
    lines.push(`## ${label} (${rows.length})`, "");
    if (rows.length === 0) {
      lines.push("_none_", "");
      continue;
    }
    lines.push(
      "| Fit | Role | Company | Location | Mode | Type | Posted | Status | ID |",
      "|----:|------|---------|----------|------|------|--------|--------|----|",
      ...rows.map(row),
      "",
    );
  }

  const scored = jobs.filter((j) => j.fitRationale);
  if (scored.length) {
    lines.push("## Hiring-manager rationales", "");
    for (const j of scored) {
      lines.push(
        `### ${j.title} @ ${j.company} - ${j.fitScore?.toFixed(1)}/10 (${j.fitVerdict ?? ""})`,
        "",
        `> ${j.fitRationale}`,
        "",
        j.gaps.length ? `**Gaps:** ${j.gaps.join("; ")}` : "",
        "",
      );
    }
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, lines.filter((l) => l !== undefined).join("\n"), "utf8");
  console.log(`Wrote ${jobs.length} jobs to ${outPath}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
