/**
 * Update one certificate from a session - status, dates, money, notes.
 *
 *   cd web
 *   npm run cert:set -- --list
 *   npm run cert:set -- --match "Security+" --status STUDYING --target 2026-11-30
 *   npm run cert:set -- --slug comptia-a-plus --status BOOKED --booked 2026-10-14 --paid 268
 *   npm run cert:set -- --match "AI-900" --notes-file ../docs/research/ai-900-plan.md
 *   npm run cert:set -- --match "ITIL" --notes "Voucher expires 12 Dec" --dry-run
 *
 * The sixth destination for written work. A CV goes to `doc:add`, a letter to
 * `doc:add --kind cover-letter`, anything else about an APPLICATION to
 * `note:add`, anything they have to SAY to `practice:add`, anything about a PERSON
 * to `contact:add` - and study notes about a CERTIFICATE belong here, on the
 * certificate, where they will be looking when they open the book.
 *
 * Notes append under a horizontal rule, exactly as note:add does. `--replace`
 * needs `--force`, because notes they typed themselves are not ours to discard.
 * Nothing here writes the catalogue half of the row: the wording of a plan
 * lives in content/certifications/*.json and is rewritten by `cert:seed`, so an
 * edit made here would vanish at the next seed and look like a bug.
 */
import fs from "fs";
import path from "path";
import { CertStatus, Prisma, PrismaClient } from "@prisma/client";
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

const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

const STATUSES = new Set(Object.values(CertStatus));

function parseDate(v: string | undefined, label: string) {
  if (v === undefined) return undefined;
  if (v === "" || v.toLowerCase() === "none") return null;
  const d = v.toLowerCase() === "today" ? new Date() : new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error(`--${label} is not a date I can read: ${v}`);
  return d;
}

async function list() {
  const certs = await prisma.certification.findMany({
    where: { archived: false },
    orderBy: [{ track: "asc" }, { order: "asc" }],
    select: {
      id: true, slug: true, name: true, code: true, track: true, phase: true,
      status: true, costGbp: true, demandAdverts: true,
    },
  });
  for (const c of certs) {
    console.log(
      `${c.slug.padEnd(34)} ${String(c.status).padEnd(10)} ${String(c.track).padEnd(15)} ` +
        `${c.costGbp === 0 ? "free" : c.costGbp === null ? "?" : `£${c.costGbp}`}`.padEnd(7) +
        ` ${String(c.demandAdverts).padStart(3)} adverts  ${c.name}${c.code ? dim(` (${c.code})`) : ""}`,
    );
  }
  console.log(dim(`\n${certs.length} certificates. Use --slug or --match.`));
}

async function resolve() {
  const slug = arg("slug");
  if (slug) {
    const cert = await prisma.certification.findUnique({ where: { slug } });
    if (!cert) throw new Error(`No certificate with slug ${slug}`);
    return cert;
  }
  const match = arg("match");
  if (!match) throw new Error("Pass --slug <slug>, --match <text>, or --list");
  const found = await prisma.certification.findMany({
    where: {
      OR: [
        { name: { contains: match, mode: "insensitive" } },
        { code: { contains: match, mode: "insensitive" } },
        { provider: { contains: match, mode: "insensitive" } },
        { slug: { contains: match.toLowerCase() } },
      ],
    },
  });
  if (found.length === 0) throw new Error(`Nothing matches "${match}"`);
  if (found.length > 1) {
    throw new Error(
      `"${match}" matches ${found.length}:\n` +
        found.map((c) => `  ${c.slug.padEnd(34)} ${c.name}`).join("\n") +
        "\nUse --slug.",
    );
  }
  return found[0];
}

async function main() {
  if (flag("list")) return list();

  const cert = await resolve();
  const data: Prisma.CertificationUpdateInput = {};
  const changes: string[] = [];

  const status = arg("status")?.toUpperCase();
  if (status) {
    if (!STATUSES.has(status as CertStatus)) {
      throw new Error(`--status must be one of: ${[...STATUSES].join(", ")}`);
    }
    data.status = status as CertStatus;
    changes.push(`status ${cert.status} -> ${status}`);
    if (status === "PASSED" && !cert.passedAt && arg("passed") === undefined) {
      data.passedAt = new Date();
      changes.push("passed today");
    }
  }

  for (const [flagName, field] of [
    ["target", "targetDate"],
    ["booked", "bookedFor"],
    ["passed", "passedAt"],
  ] as const) {
    const parsed = parseDate(arg(flagName), flagName);
    if (parsed !== undefined) {
      (data as Record<string, unknown>)[field] = parsed;
      changes.push(`${field} ${parsed ? parsed.toISOString().slice(0, 10) : "cleared"}`);
    }
  }

  const paid = arg("paid");
  if (paid !== undefined) {
    data.costPaidGbp = paid === "" ? null : Math.max(0, Math.round(Number(paid) || 0));
    changes.push(`paid £${paid}`);
  }

  const hours = arg("hours");
  if (hours !== undefined) {
    data.hoursDone = Math.max(0, Number(hours) || 0);
    changes.push(`${hours} hours studied`);
  }

  if (flag("pin")) {
    data.pinned = true;
    changes.push("pinned");
  }
  if (flag("unpin")) {
    data.pinned = false;
    changes.push("unpinned");
  }

  const tags = arg("tags");
  if (tags !== undefined) {
    data.tags = tags.split(",").map((t) => t.trim()).filter(Boolean);
    changes.push(`tags: ${tags}`);
  }

  /* --- the notes ------------------------------------------------------- */
  const file = arg("notes-file");
  const text = arg("notes");
  if (file || text) {
    const raw = file ? fs.readFileSync(path.resolve(file), "utf8") : (text as string);
    const title = arg("title");
    const stamp = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

    const added: Node[] = [];
    if (title) added.push({ type: "heading", attrs: { level: 2 }, content: inline(title) });
    added.push(...markdownToTiptap(raw));
    added.push(para(`Added ${stamp}.`));

    const replace = flag("replace");
    const existing = (cert.notesJson as { content?: Node[] } | null) ?? null;
    const existingContent = Array.isArray(existing?.content) ? existing!.content! : [];

    if (replace && existingContent.length > 0 && !flag("force")) {
      throw new Error(
        `--replace would discard ${existingContent.length} existing block(s) of notes on ${cert.name}. ` +
          `Pass --force, or drop --replace to append.`,
      );
    }

    const content: Node[] = replace
      ? added
      : existingContent.length > 0
        ? [...existingContent, { type: "horizontalRule" }, ...added]
        : added;

    const doc = { type: "doc", content };
    data.notesJson = doc as unknown as Prisma.InputJsonObject;
    data.notesText = tiptapToText(doc);
    changes.push(`${replace ? "replaced" : "appended"} notes (${added.length} blocks)`);
  }

  if (changes.length === 0) {
    throw new Error("Nothing to change. Pass --status, --target, --booked, --paid, --hours, --notes or --notes-file.");
  }

  if (flag("dry-run")) {
    console.log(`\x1b[33mDry run - nothing written.\x1b[0m`);
    console.log(`  ${cert.name} ${dim(cert.slug)}`);
    for (const c of changes) console.log(`  ${c}`);
    return;
  }

  await prisma.certification.update({ where: { id: cert.id }, data });

  console.log(`${green("updated")} ${cert.name}`);
  for (const c of changes) console.log(`  ${c}`);
  console.log(dim(`  http://localhost:37370/certifications/${cert.id}`));
}

main()
  .catch((e) => {
    console.error(`\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
