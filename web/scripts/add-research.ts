/**
 * Put a dossier into the Research tab, and link it to jobs, people and certificates.
 *
 * The request, 2026-10-03:
 *   "Sometime I want to do in depeth research about the company and it
 *    oppertunties to get ready or ready for interview, so I belive we need a
 *    new tab, which can be link to network, Job, those 2 are special maybe
 *    certs as well."
 *
 * The seventh destination for written work. A CV goes to `doc:add`, a letter to
 * `doc:add --kind cover-letter`, anything else about ONE application to
 * `note:add`, anything they have to SAY to `practice:add`, anything about a PERSON
 * to `contact:add`, study notes to `cert:set` - and a deep dive on a COMPANY, an
 * EVENT or an INTERVIEW comes here, because it outlives any one job or person.
 *
 *   cd web
 *   npm run research:add -- --title "Acme" --company "Acme" \
 *     --kind COMPANY --status RESEARCHING --website acme.com \
 *     --careers acme.com/careers --ready-by 2026-10-10 \
 *     --summary "Met at the careers fair - early-careers roles open soon" \
 *     --notes-file ../docs/research/acme.md
 *
 *   npm run research:add -- --match "Acme" --link-company     # every job and person there
 *   npm run research:add -- --match "Acme" --job <id> --link-note "..."
 *   npm run research:add -- --match "Acme" --cert-match "Security+"
 *   npm run research:add -- --list
 *
 * It MATCHES on the title before creating, so running it twice updates the
 * dossier instead of making a second one. Notes APPEND under a horizontal rule,
 * exactly as note:add and contact:add do, so research they have typed themselves is
 * never overwritten. `--replace` needs `--force`.
 */
import fs from "fs";
import path from "path";
import { Prisma, PrismaClient } from "@prisma/client";
import type { ResearchKind, ResearchStatus } from "@prisma/client";
import { tiptapToText } from "../src/lib/utils";
import { markdownToTiptap, inline, para, type Node } from "./lib/markdown-tiptap";

const prisma = new PrismaClient();
const args = process.argv.slice(2);

function arg(name: string) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
/** Every value of a flag that may be passed more than once, commas split too. */
function all(name: string) {
  const out: string[] = [];
  args.forEach((a, i) => {
    if (a === `--${name}` && args[i + 1]) out.push(...args[i + 1].split(",").map((s) => s.trim()));
  });
  return out.filter(Boolean);
}
function flag(name: string) {
  return args.includes(`--${name}`);
}

const KINDS: ResearchKind[] = ["COMPANY", "INTERVIEW", "EVENT", "TOPIC"];
const STATUSES: ResearchStatus[] = ["TO_DO", "RESEARCHING", "READY", "DONE"];

function pickEnum<T extends string>(list: T[], value: string | undefined, what: string): T | undefined {
  if (!value) return undefined;
  const v = value.toUpperCase().replace(/-/g, "_") as T;
  if (!list.includes(v)) throw new Error(`Unknown ${what} "${value}". One of: ${list.join(", ")}`);
  return v;
}

function url(v: string | undefined) {
  if (v === undefined) return undefined;
  const s = v.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+/.test(s)) return `https://${s}`;
  return s;
}

function when(v: string | undefined) {
  if (v === undefined) return undefined;
  const s = v.trim();
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error(`"${v}" is not a date I can read.`);
  return d;
}

async function listAll() {
  const rows = await prisma.research.findMany({
    orderBy: [{ archived: "asc" }, { updatedAt: "desc" }],
    include: { _count: { select: { jobs: true, contacts: true, certs: true } } },
  });
  if (rows.length === 0) {
    console.log("No research yet.");
    return;
  }
  for (const r of rows) {
    console.log(
      `${r.id}  ${r.title}${r.company && r.company !== r.title ? ` @ ${r.company}` : ""}` +
        `  [${r.kind}, ${r.status}${r.archived ? ", archived" : ""}]` +
        `  ${r._count.jobs} job(s), ${r._count.contacts} person(s), ${r._count.certs} cert(s)`,
    );
  }
}

async function resolveExisting() {
  const id = arg("id");
  if (id) {
    const found = await prisma.research.findUnique({ where: { id } });
    if (!found) throw new Error(`No research with id ${id}`);
    return found;
  }
  const match = arg("match") ?? arg("title");
  if (!match) return null;
  const found = await prisma.research.findMany({
    where: { title: { contains: match, mode: "insensitive" } },
  });
  if (found.length === 0) return null;
  // An exact title wins over the substring matches it is part of.
  const exact = found.filter((r) => r.title.toLowerCase() === match.toLowerCase());
  if (exact.length === 1) return exact[0];
  if (found.length > 1) {
    throw new Error(
      `"${match}" matches ${found.length} dossiers:\n` +
        found.map((r) => `  ${r.id}  ${r.title}`).join("\n") +
        "\nUse --id <id>.",
    );
  }
  return found[0];
}

/** Ids given directly, plus a --x-match that must resolve to exactly one record. */
async function resolveTargets(): Promise<{
  jobs: { id: string; label: string }[];
  contacts: { id: string; label: string }[];
  certs: { id: string; label: string }[];
}> {
  const jobs: { id: string; label: string }[] = [];
  for (const id of all("job")) {
    const j = await prisma.job.findUnique({ where: { id }, select: { id: true, title: true, company: true } });
    if (!j) throw new Error(`No job with id ${id}`);
    jobs.push({ id: j.id, label: `${j.title} @ ${j.company}` });
  }
  for (const m of all("job-match")) {
    const hits = await prisma.job.findMany({
      where: {
        OR: [
          { title: { contains: m, mode: "insensitive" } },
          { company: { contains: m, mode: "insensitive" } },
        ],
      },
      select: { id: true, title: true, company: true },
    });
    if (hits.length !== 1) {
      throw new Error(
        `"${m}" matches ${hits.length} jobs` +
          (hits.length ? `:\n${hits.map((j) => `  ${j.id}  ${j.title} @ ${j.company}`).join("\n")}` : "") +
          "\nUse --job <id>.",
      );
    }
    jobs.push({ id: hits[0].id, label: `${hits[0].title} @ ${hits[0].company}` });
  }

  const contacts: { id: string; label: string }[] = [];
  for (const id of all("contact")) {
    const c = await prisma.contact.findUnique({ where: { id }, select: { id: true, name: true, company: true } });
    if (!c) throw new Error(`No contact with id ${id}`);
    contacts.push({ id: c.id, label: `${c.name} @ ${c.company}` });
  }
  for (const m of all("contact-match")) {
    const hits = await prisma.contact.findMany({
      where: { name: { contains: m, mode: "insensitive" } },
      select: { id: true, name: true, company: true },
    });
    if (hits.length !== 1) {
      throw new Error(
        `"${m}" matches ${hits.length} contacts` +
          (hits.length ? `:\n${hits.map((c) => `  ${c.id}  ${c.name} @ ${c.company}`).join("\n")}` : "") +
          "\nUse --contact <id>.",
      );
    }
    contacts.push({ id: hits[0].id, label: `${hits[0].name} @ ${hits[0].company}` });
  }

  const certs: { id: string; label: string }[] = [];
  for (const id of all("cert")) {
    const c = await prisma.certification.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!c) throw new Error(`No certification with id ${id}`);
    certs.push({ id: c.id, label: c.name });
  }
  for (const m of all("cert-match")) {
    const hits = await prisma.certification.findMany({
      where: {
        archived: false,
        OR: [
          { name: { contains: m, mode: "insensitive" } },
          { code: { contains: m, mode: "insensitive" } },
          { slug: { contains: m, mode: "insensitive" } },
        ],
      },
      select: { id: true, name: true },
    });
    if (hits.length !== 1) {
      throw new Error(
        `"${m}" matches ${hits.length} certifications` +
          (hits.length ? `:\n${hits.map((c) => `  ${c.id}  ${c.name}`).join("\n")}` : "") +
          "\nUse --cert <id>.",
      );
    }
    certs.push({ id: hits[0].id, label: hits[0].name });
  }

  return { jobs, contacts, certs };
}

async function main() {
  if (flag("list")) return listAll();

  const dryRun = flag("dry-run");
  const existing = await resolveExisting();
  const title = arg("title") ?? existing?.title;
  if (!title) {
    throw new Error('Pass --title "Acme" to start one, --match/--id to update one, or --list.');
  }

  /* Only the fields actually passed are written, so a status change cannot
     blank a URL filled in through the app. */
  const data: Prisma.ResearchUncheckedCreateInput = { title };
  const set = <K extends keyof Prisma.ResearchUncheckedCreateInput>(
    key: K,
    value: Prisma.ResearchUncheckedCreateInput[K] | undefined,
  ) => {
    if (value !== undefined) data[key] = value;
  };

  set("company", arg("company"));
  set("kind", pickEnum(KINDS, arg("kind"), "kind"));
  set("status", pickEnum(STATUSES, arg("status"), "status"));
  set("summary", arg("summary"));
  set("location", arg("location"));
  set("websiteUrl", url(arg("website")));
  set("careersUrl", url(arg("careers")));
  set("linkedinUrl", url(arg("linkedin")));
  set("readyBy", when(arg("ready-by")));
  if (arg("tags") !== undefined) {
    data.tags = arg("tags")!.split(",").map((t) => t.trim()).filter(Boolean);
  }
  if (flag("archive")) data.archived = true;
  if (flag("unarchive")) data.archived = false;
  if (flag("pin")) data.pinned = true;
  // A company dossier is about its own employer, so the company search finds it.
  const kind = data.kind ?? existing?.kind ?? "COMPANY";
  if (kind === "COMPANY" && !data.company && !existing?.company) data.company = title;

  /* ---- the notes ---- */
  const notesFile = arg("notes-file") ?? arg("file");
  const notesText = arg("notes") ?? arg("text");
  let doc: { type: string; content: Node[] } | null = null;
  let addedBlocks = 0;

  if (notesFile || notesText) {
    const raw = notesFile ? fs.readFileSync(path.resolve(notesFile), "utf8") : (notesText as string);
    const heading = arg("heading");
    const stamp = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

    const added: Node[] = [];
    if (heading) added.push({ type: "heading", attrs: { level: 2 }, content: inline(heading) });
    added.push(...markdownToTiptap(raw));
    added.push(para(`Added ${stamp}.`));
    addedBlocks = added.length;

    const replace = flag("replace");
    const current = (existing?.notesJson as { content?: Node[] } | null) ?? null;
    const currentContent = Array.isArray(current?.content) ? current!.content! : [];

    if (replace && currentContent.length > 0 && !flag("force")) {
      throw new Error(
        `--replace would discard ${currentContent.length} existing block(s) of research on ${title}. ` +
          `Pass --force if that is really what you want, or drop --replace to append.`,
      );
    }

    const content: Node[] = replace
      ? added
      : currentContent.length > 0
        ? [...currentContent, { type: "horizontalRule" }, ...added]
        : added;

    doc = { type: "doc", content };
    data.notesJson = doc as unknown as Prisma.InputJsonObject;
    data.notesText = tiptapToText(doc);
  }

  /* ---- the links ---- */
  const targets = await resolveTargets();
  if (flag("link-company")) {
    const company = (data.company as string | undefined) ?? existing?.company ?? "";
    if (company.trim().length < 2) throw new Error("--link-company needs a --company on the dossier.");
    const [jobs, contacts] = await Promise.all([
      prisma.job.findMany({
        where: { company: { contains: company, mode: "insensitive" }, status: { not: "ARCHIVED" } },
        select: { id: true, title: true, company: true },
      }),
      prisma.contact.findMany({
        where: { company: { contains: company, mode: "insensitive" }, archived: false },
        select: { id: true, name: true, company: true },
      }),
    ]);
    for (const j of jobs) {
      if (!targets.jobs.some((t) => t.id === j.id)) targets.jobs.push({ id: j.id, label: `${j.title} @ ${j.company}` });
    }
    for (const c of contacts) {
      if (!targets.contacts.some((t) => t.id === c.id)) targets.contacts.push({ id: c.id, label: `${c.name} @ ${c.company}` });
    }
  }
  const linkNote = arg("link-note") ?? null;

  if (dryRun) {
    console.log("\x1b[33mDry run - nothing written.\x1b[0m");
    console.log(`  ${existing ? "update" : "create"}: ${title}`);
    for (const [k, v] of Object.entries(data)) {
      if (k === "notesJson" || k === "notesText" || k === "title") continue;
      console.log(`    ${k} = ${String(v)}`);
    }
    if (doc) {
      const text = tiptapToText(doc);
      console.log(`    notes: ${addedBlocks} new block(s), ${text.length} chars total`);
      console.log("\n" + text.slice(0, 600) + (text.length > 600 ? "\n..." : ""));
    }
    for (const j of targets.jobs) console.log(`    link job: ${j.label}`);
    for (const c of targets.contacts) console.log(`    link person: ${c.label}`);
    for (const c of targets.certs) console.log(`    link cert: ${c.label}`);
    return;
  }

  const research = existing
    ? await prisma.research.update({ where: { id: existing.id }, data })
    : await prisma.research.create({ data });

  for (const j of targets.jobs) {
    await prisma.researchJob.upsert({
      where: { researchId_jobId: { researchId: research.id, jobId: j.id } },
      create: { researchId: research.id, jobId: j.id, note: linkNote },
      update: linkNote ? { note: linkNote } : {},
    });
  }
  for (const c of targets.contacts) {
    await prisma.researchContact.upsert({
      where: { researchId_contactId: { researchId: research.id, contactId: c.id } },
      create: { researchId: research.id, contactId: c.id, note: linkNote },
      update: linkNote ? { note: linkNote } : {},
    });
  }
  for (const c of targets.certs) {
    await prisma.researchCert.upsert({
      where: { researchId_certificationId: { researchId: research.id, certificationId: c.id } },
      create: { researchId: research.id, certificationId: c.id, note: linkNote },
      update: linkNote ? { note: linkNote } : {},
    });
  }

  console.log(`\x1b[32m${existing ? "Updated" : "Added"}\x1b[0m ${research.title}`);
  if (addedBlocks) console.log(`  notes: ${addedBlocks} block(s) appended`);
  for (const j of targets.jobs) console.log(`  linked job: ${j.label}`);
  for (const c of targets.contacts) console.log(`  linked person: ${c.label}`);
  for (const c of targets.certs) console.log(`  linked cert: ${c.label}`);
  console.log(`  http://localhost:37370/research/${research.id}`);
}

main()
  .catch((e) => {
    console.error(`\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
