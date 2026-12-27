/**
 * Open every job's apply link, see whether it can actually be read, and record
 * the answer on the job itself.
 *
 *   cd web
 *   npm run jobs:check-links                 # every job with a link but no description
 *   npm run jobs:check-links -- --all        # re-check every job that has a link
 *   npm run jobs:check-links -- --job <id>   # one job
 *   npm run jobs:check-links -- --write      # also fill in blank fields from the page
 *   npm run jobs:check-links -- --dry-run    # fetch, report, change nothing
 *
 * Why this exists: Glassdoor, Totaljobs, LinkedIn and Reed's own pages answer a
 * script with a 403, so those jobs can never be scored from the link alone. Left
 * alone they sit on the board unscored with no explanation. This writes a
 * `linkCheck` of BLOCKED / GONE / FAILED against them, which the dashboard turns
 * into a "needs a PDF" badge telling the user to save the page themselves. Uploading
 * that PDF clears the badge automatically.
 *
 * Free: ordinary page fetches, no API and no key. It rate-limits itself because
 * these are other people's servers.
 */
import { PrismaClient, type LinkCheck } from "@prisma/client";
import { enrichOne } from "./sources/enrich";
import { C, has, num, sleep, val } from "./sources/lib";

const prisma = new PrismaClient();

const RATE_LIMIT_MS = 1500;
const LIMIT = num("limit", 40);
const dryRun = has("dry-run");
const write = has("write");
const recheckAll = has("all");
const onlyJob = val("job");

/** A page that loads but yields almost nothing is not a usable description. */
const MIN_USEFUL_DESCRIPTION = 400;

async function main() {
  const jobs = await prisma.job.findMany({
    where: onlyJob
      ? { id: onlyJob }
      : recheckAll
        ? { applyUrl: { not: null } }
        : {
            // A job that already carries its description does not need its link
            // opened: the Indeed connector hands back full text while the
            // to.indeed.com link itself 403s, and re-checking those would badge
            // perfectly scoreable jobs as broken.
            applyUrl: { not: null },
            OR: [{ description: null }, { description: "" }],
          },
    orderBy: { discoveredAt: "desc" },
    select: {
      id: true, title: true, company: true, location: true, applyUrl: true,
      description: true, salaryRaw: true, postedAt: true, closingAt: true,
      linkCheck: true,
    },
  });

  const batch = jobs.slice(0, LIMIT);

  console.log(`${C.bold}Link check${C.reset} ${C.dim}(opening each posting directly)${C.reset}`);
  console.log(`  jobs      ${batch.length}${jobs.length > batch.length ? ` of ${jobs.length} (--limit to raise)` : ""}`);
  console.log(`  mode      ${dryRun ? "dry run - nothing will be saved" : write ? "check + fill blank fields" : "check only"}\n`);

  if (batch.length === 0) {
    console.log(`${C.dim}Nothing to check.${C.reset}`);
    return;
  }

  const tally: Record<string, number> = {};

  for (const [i, job] of batch.entries()) {
    const label = `${job.title}${job.company ? ` - ${job.company}` : ""}`.slice(0, 52);
    process.stdout.write(`  ${C.dim}[${i + 1}/${batch.length}]${C.reset} ${label.padEnd(54)} `);

    const { result, failure } = await enrichOne({
      title: job.title,
      company: job.company || null,
      location: job.location || null,
      applyUrl: job.applyUrl!,
      source: "link-check",
    });

    let check: LinkCheck;
    let note: string;
    const updates: Record<string, unknown> = {};

    if (failure) {
      check = failure.kind;
      note = failure.why;
      console.log(`${C.red}${failure.kind}${C.reset} ${C.dim}${failure.why}${C.reset}`);
    } else {
      const desc = result!.candidate.description ?? "";
      if (desc.length < MIN_USEFUL_DESCRIPTION) {
        // The page answered but there is no job description on it - almost
        // always a login wall or a JavaScript-only page. Same remedy as a 403.
        check = "FAILED";
        note = `page loaded but carried no readable job description (${desc.length} chars) - save it as a PDF`;
        console.log(`${C.yellow}FAILED${C.reset} ${C.dim}nothing readable on the page${C.reset}`);
      } else {
        check = "OK";
        note = `read from the page (${result!.method})`;
        console.log(`${C.green}OK${C.reset} ${C.dim}${result!.method}, ${desc.length} chars${C.reset}`);

        if (write) {
          // Only ever fill blanks. Anything already on the record was put there
          // by a structured source or by the user, and both beat scraped text.
          const c = result!.candidate;
          if (!job.description) updates.description = desc;
          if (!job.company && c.company) updates.company = c.company;
          if (!job.location && c.location) updates.location = c.location;
          if (!job.salaryRaw && c.salaryRaw) updates.salaryRaw = c.salaryRaw;
          if (!job.postedAt && c.postedAt) updates.postedAt = new Date(c.postedAt);
          const closing = (c.notes ?? []).find((n) => n.startsWith("CLOSING DATE: "));
          if (!job.closingAt && closing) {
            const d = new Date(closing.replace("CLOSING DATE: ", "").trim());
            if (!Number.isNaN(d.getTime())) updates.closingAt = d;
          }
        }
      }
    }

    tally[check] = (tally[check] ?? 0) + 1;

    if (!dryRun) {
      await prisma.job.update({
        where: { id: job.id },
        data: {
          ...updates,
          linkCheck: check,
          linkCheckNote: note,
          linkCheckedAt: new Date(),
        },
      });
      if (Object.keys(updates).length) {
        await prisma.activity.create({
          data: {
            jobId: job.id,
            type: "FIELD_UPDATED",
            message: `Filled ${Object.keys(updates).join(", ")} by reading the posting`,
          },
        });
      }
    }

    if (i < batch.length - 1) await sleep(RATE_LIMIT_MS);
  }

  const needsPdf = (tally.BLOCKED ?? 0) + (tally.FAILED ?? 0);
  console.log(`\n${C.bold}Done.${C.reset} ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  if (needsPdf > 0) {
    console.log(
      `${C.yellow}${needsPdf} posting${needsPdf === 1 ? "" : "s"} cannot be read automatically.${C.reset} ` +
        `${C.dim}They are badged "needs a PDF" on the dashboard - filter for it, open each one, save the page as a PDF and upload it under Files.${C.reset}`,
    );
  }
  if (dryRun) console.log(`${C.dim}Dry run - nothing was saved.${C.reset}`);
}

main()
  .catch((e) => {
    console.error(`${C.red}${e instanceof Error ? e.message : e}${C.reset}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
