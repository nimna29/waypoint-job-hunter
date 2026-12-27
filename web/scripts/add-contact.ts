/**
 * Put a person into the Network tab, and their research into that person's notes.
 *
 * The request, 2026-09-12:
 *   "I'm doing manual talking with hiring people or any other connections I
 *    know, so I need to maintain same kind of my notes for that... Also in
 *    these note I will research about their company as well, like their
 *    linkedin, website info."
 *
 * So this is the outreach half of the same rule that governs everything else
 * written in this repo: a CV goes to `doc:add`, a cover letter to
 * `doc:add --kind cover-letter`, anything else about an APPLICATION to
 * `note:add`, anything they have to SAY to `practice:add` - and anything about a
 * PERSON comes here. Research that lives in a markdown file they have to go
 * hunting for does not count as delivered.
 *
 *   cd web
 *   npm run contact:add -- --name "Jane Smith" --company "Acme Ltd" \
 *     --role "Security Software Engineer" --kind ALUMNI \
 *     --profile-url "linkedin.com/in/jane-smith" \
 *     --notes-file ../docs/research/acme.md
 *
 *   npm run contact:add -- --match "Jane Smith" --stage MESSAGED --logged today
 *   npm run contact:add -- --match "Jane Smith" --job <jobId> --job-note "..."
 *   npm run contact:add -- --list
 *
 *   # a COMPANY rather than a person - research before anyone there is named
 *   npm run contact:add -- --name "Acme Ltd" --kind COMPANY \
 *     --location Leeds --company-url acme.com --notes-file ../docs/research/acme.md
 *
 * It MATCHES on name + company before creating, so running it twice updates the
 * person instead of producing a second card for them. Notes APPEND under a
 * horizontal rule, exactly as note:add does, so research they have typed themselves
 * is never overwritten.
 *
 * Nothing here contacts anybody. See docs/outreach-playbook.md: every message
 * is sent by the user, by hand, from their own account.
 */
import fs from "fs";
import path from "path";
import { Prisma, PrismaClient } from "@prisma/client";
import type { ContactStage, ContactKind, ContactChannel } from "@prisma/client";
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

const STAGES: ContactStage[] = [
  "TO_CONTACT", "REQUEST_SENT", "CONNECTED", "MESSAGED", "REPLIED",
  "CALL_BOOKED", "REFERRED", "NO_REPLY", "CLOSED",
];
const KINDS: ContactKind[] = [
  "ALUMNI", "HIRING_MANAGER", "ENGINEER", "INTERNAL_RECRUITER", "AGENCY",
  "FRIEND", "EVENT", "COMPANY", "OTHER",
];
const CHANNELS: ContactChannel[] = [
  "LINKEDIN", "EMAIL", "PHONE", "IN_PERSON", "REFERRAL", "OTHER",
];

function pickEnum<T extends string>(list: T[], value: string | undefined, what: string): T | undefined {
  if (!value) return undefined;
  const v = value.toUpperCase().replace(/-/g, "_") as T;
  if (!list.includes(v)) {
    throw new Error(`Unknown ${what} "${value}". One of: ${list.join(", ")}`);
  }
  return v;
}

/** Bare domains are how a profile gets pasted, so http is assumed. */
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
  if (s.toLowerCase() === "today") return new Date();
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error(`"${v}" is not a date I can read.`);
  return d;
}

async function listAll() {
  const contacts = await prisma.contact.findMany({
    orderBy: [{ archived: "asc" }, { updatedAt: "desc" }],
    include: { _count: { select: { jobs: true } } },
  });
  if (contacts.length === 0) {
    console.log("Nobody in the network yet.");
    return;
  }
  for (const c of contacts) {
    console.log(
      `${c.id}  ${c.name}${c.company ? ` @ ${c.company}` : ""}` +
        `  [${c.stage}${c.archived ? ", archived" : ""}]` +
        `  ${c._count.jobs} job link(s)`,
    );
  }
}

async function resolveExisting() {
  const id = arg("id");
  if (id) {
    const found = await prisma.contact.findUnique({ where: { id } });
    if (!found) throw new Error(`No contact with id ${id}`);
    return found;
  }

  const match = arg("match") ?? arg("name");
  if (!match) return null;

  const company = arg("company");
  const found = await prisma.contact.findMany({
    where: {
      name: { contains: match, mode: "insensitive" },
      ...(company ? { company: { contains: company, mode: "insensitive" } } : {}),
    },
  });
  if (found.length === 0) return null;
  if (found.length > 1) {
    throw new Error(
      `"${match}" matches ${found.length} contacts:\n` +
        found.map((c) => `  ${c.id}  ${c.name} @ ${c.company}`).join("\n") +
        "\nUse --id <id>.",
    );
  }
  return found[0];
}

async function main() {
  if (flag("list")) return listAll();

  const dryRun = flag("dry-run");
  const existing = await resolveExisting();
  const name = arg("name") ?? existing?.name;
  if (!name) {
    throw new Error(
      "Pass --name \"Their Name\" to add somebody, --match/--id to update one, or --list.",
    );
  }

  /* Only the fields actually passed are written, so updating a stage cannot
     blank a profile URL that was filled in through the app. */
  const data: Prisma.ContactUncheckedCreateInput = { name };
  const set = <K extends keyof Prisma.ContactUncheckedCreateInput>(
    key: K,
    value: Prisma.ContactUncheckedCreateInput[K] | undefined,
  ) => {
    if (value !== undefined) data[key] = value;
  };

  set("role", arg("role"));
  set("company", arg("company"));
  set("location", arg("location"));
  set("email", arg("email"));
  set("phone", arg("phone"));
  set("profileUrl", url(arg("profile-url")));
  set("companyUrl", url(arg("company-url")));
  set("companyLinkedin", url(arg("company-linkedin")));
  set("stage", pickEnum(STAGES, arg("stage"), "stage"));
  set("kind", pickEnum(KINDS, arg("kind"), "kind"));
  // A company card is its own employer, so searching the company finds it.
  if (data.kind === "COMPANY" && !data.company && !existing?.company) data.company = name;
  set("channel", pickEnum(CHANNELS, arg("channel"), "channel"));
  set("nextFollowUpAt", when(arg("follow-up")));
  set("lastContactedAt", when(arg("logged")));
  if (arg("tags") !== undefined) {
    data.tags = arg("tags")!.split(",").map((t) => t.trim()).filter(Boolean);
  }
  if (flag("archive")) data.archived = true;
  if (flag("unarchive")) data.archived = false;

  /* --logged has to mean exactly what the "Sent a message today" button means,
     or the two disagree about the one number the stop rule depends on. The
     playbook allows 2-3 follow-ups and then silence, and `messagesSent` is what
     raises the note telling them to stop - so a message logged from a session
     has to count the same as one logged in the app. */
  if (data.lastContactedAt) {
    if (!existing?.firstContactedAt) data.firstContactedAt = data.lastContactedAt;
    data.messagesSent = (existing?.messagesSent ?? 0) + 1;
    if (arg("follow-up") === undefined) {
      const next = new Date(data.lastContactedAt as Date);
      next.setDate(next.getDate() + 5);
      data.nextFollowUpAt = next;
    }
  }

  /* ---- the notes ---- */
  const notesFile = arg("notes-file") ?? arg("file");
  const notesText = arg("notes") ?? arg("text");
  let doc: { type: string; content: Node[] } | null = null;
  let addedBlocks = 0;

  if (notesFile || notesText) {
    const raw = notesFile
      ? fs.readFileSync(path.resolve(notesFile), "utf8")
      : (notesText as string);
    const title = arg("title");
    const stamp = new Date().toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    const added: Node[] = [];
    if (title) added.push({ type: "heading", attrs: { level: 2 }, content: inline(title) });
    added.push(...markdownToTiptap(raw));
    added.push(para(`Added ${stamp}.`));
    addedBlocks = added.length;

    const replace = flag("replace");
    const current = (existing?.notesJson as { content?: Node[] } | null) ?? null;
    const currentContent = Array.isArray(current?.content) ? current!.content! : [];

    if (replace && currentContent.length > 0 && !flag("force")) {
      throw new Error(
        `--replace would discard ${currentContent.length} existing block(s) of notes on ${name}. ` +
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

  /* ---- the job link ---- */
  const jobId = arg("job");
  const jobMatch = arg("job-match");
  let job: { id: string; title: string; company: string } | null = null;
  if (jobId || jobMatch) {
    if (jobId) {
      job = await prisma.job.findUnique({
        where: { id: jobId },
        select: { id: true, title: true, company: true },
      });
      if (!job) throw new Error(`No job with id ${jobId}`);
    } else {
      const hits = await prisma.job.findMany({
        where: {
          OR: [
            { title: { contains: jobMatch!, mode: "insensitive" } },
            { company: { contains: jobMatch!, mode: "insensitive" } },
          ],
        },
        select: { id: true, title: true, company: true },
      });
      if (hits.length === 0) throw new Error(`No job matches "${jobMatch}"`);
      if (hits.length > 1) {
        throw new Error(
          `"${jobMatch}" matches ${hits.length} jobs:\n` +
            hits.map((j) => `  ${j.id}  ${j.title} @ ${j.company}`).join("\n") +
            "\nUse --job <id>.",
        );
      }
      job = hits[0];
    }
  }

  if (dryRun) {
    console.log("\x1b[33mDry run - nothing written.\x1b[0m");
    console.log(`  ${existing ? "update" : "create"}: ${name}${data.company ? ` @ ${data.company}` : ""}`);
    for (const [k, v] of Object.entries(data)) {
      if (k === "notesJson" || k === "notesText" || k === "name") continue;
      console.log(`    ${k} = ${String(v)}`);
    }
    if (doc) {
      const text = tiptapToText(doc);
      console.log(`    notes: ${addedBlocks} new block(s), ${text.length} chars total`);
      console.log("\n" + text.slice(0, 600) + (text.length > 600 ? "\n..." : ""));
    }
    if (job) console.log(`    link job: ${job.title} @ ${job.company}`);
    return;
  }

  const contact = existing
    ? await prisma.contact.update({ where: { id: existing.id }, data })
    : await prisma.contact.create({ data });

  if (job) {
    await prisma.contactJob.upsert({
      where: { contactId_jobId: { contactId: contact.id, jobId: job.id } },
      create: { contactId: contact.id, jobId: job.id, note: arg("job-note") ?? null },
      update: arg("job-note") ? { note: arg("job-note")! } : {},
    });
  }

  console.log(
    `\x1b[32m${existing ? "Updated" : "Added"}\x1b[0m ${contact.name}` +
      (contact.company ? ` @ ${contact.company}` : ""),
  );
  if (addedBlocks) console.log(`  notes: ${addedBlocks} block(s) appended`);
  if (job) console.log(`  linked to ${job.title} @ ${job.company}`);
  console.log(`  http://localhost:37370/network/${contact.id}`);
}

main()
  .catch((e) => {
    console.error(`\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m`);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
