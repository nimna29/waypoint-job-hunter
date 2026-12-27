import { promises as fs } from "fs";
import path from "path";
import { prisma } from "@/lib/db";
import { REPO_ROOT } from "@/lib/uploads";
import { plain, runScript } from "@/lib/tasks";
import { readRepoFile } from "@/lib/llm/context";
import { documentName, getProfile } from "@/lib/profile";
import { SKILLS } from "@/lib/ats/dictionary";
import { normalise } from "@/lib/ats/score";
import { CV_MAX_WORDS, type CvBuildResult } from "@/lib/llm/catalog";

/**
 * A tailored CV from the AI chat, built as a real Word file - 2026-11-09.
 *
 * Their words: "the entire process should be automated". The chat writes the
 * PROFILE paragraph and picks a base CV; this merges that into the base
 * recipe and runs the same `cv:build` a Claude Code session runs - their own
 * template, the two-page measurement in Word, the ATS score, the attachment
 * on the job and the vault push. Nothing else on the CV is touched, so a
 * model cannot drop a skill or misspell their email address (Gemma did both
 * when it wrote the CV out as text).
 */

export const CV_BASE_FILES = {
  general: "profile/general-cv-recipe.json",
  cyber: "profile/general-cyber-cv-recipe.json",
  balanced: "profile/general-balanced-cv-recipe.json",
  other: "profile/general-other-cv-recipe.json",
} as const;
export type CvBase = keyof typeof CV_BASE_FILES;

type Bold = { in: string; terms: string[]; _why?: string };
/** A shorter version of some paragraphs, swapped in before anything is cut (see trimSteps). */
type ShortForm = { label: string; replace: { find: string; with: string }[] };
type Group = { name: string; rename?: string; keywords?: string };
type Recipe = Record<string, unknown> & {
  profile: string;
  out?: string;
  order?: string[];
  skillGroups?: Group[];
  bold?: Bold[];
};

const sweepDashes = (s: string) => s.replace(/[‒–—―−]/g, "-");
const slug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const safe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Whole-phrase test on normalised text, the way the ATS simulator matches. */
function mentions(haystack: string, phrase: string) {
  const body = normalise(phrase).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return body ? new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`).test(haystack) : false;
}

/** The paragraph as it will be written: no markdown, no smart dashes, one line. */
function cleanProfile(s: string) {
  return sweepDashes(s)
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Skill groups in the order the advert cares about them: the group with the
 * most of its own keywords in the advert first, ties keeping the base order.
 * Deterministic - no model involved - and it only moves groups, never edits them.
 */
function orderForAdvert(recipe: Recipe, advert: string): string[] | null {
  if (!recipe.order?.length || !advert.trim()) return null;
  const hay = normalise(advert);
  const alias = new Map<string, string>();
  const keywords = new Map<string, string[]>();
  for (const g of recipe.skillGroups ?? []) {
    const shown = g.rename ?? g.name;
    if (g.rename) alias.set(g.name, g.rename);
    keywords.set(
      shown,
      (g.keywords ?? "")
        .split(",")
        .map((k) => k.replace(/\(.*?\)/g, "").trim())
        // "Go", "C" and the like match ordinary prose; two-letter acronyms (AI, QA) are kept.
        .filter((k) => k.length >= 3 || /^[A-Z0-9#+]{2}$/.test(k)),
    );
  }
  const shown = recipe.order.map((n) => alias.get(n) ?? n);
  const hits = (n: string) => (keywords.get(n) ?? []).filter((k) => mentions(hay, k)).length;
  return shown
    .map((n, i) => ({ n, i, h: hits(n) }))
    .sort((a, b) => b.h - a.h || a.i - b.i)
    .map((x) => x.n);
}

/** Things worth a look before they send it. Never blocks the build. */
async function warningsFor(profile: string, title: string): Promise<string[]> {
  const out: string[] = [];
  const p = normalise(profile);
  if (title && !mentions(p, title)) out.push(`The advertised title "${title}" is not in the paragraph.`);
  if (/^(i am writing|currently pursuing)/i.test(profile)) out.push("It opens the way every other applicant does.");
  /* CLAUDE.md rule 13: no self-assessment on a CV - the evidence says it. */
  const praise = ["extensive", "expert", "world-class", "passionate", "highly skilled", "proven track record", "exceptional"]
    .filter((w) => mentions(p, w));
  if (praise.length) out.push(`Self-assessment a CV should leave to the evidence: "${praise.join('", "')}".`);
  const bank = await readRepoFile("profile/master-cv.md");
  if (bank) {
    const cv = normalise(bank);
    const unknown = SKILLS.filter((s) => s.weight === 3)
      .filter((s) => [s.term, ...(s.aliases ?? [])].some((t) => t.length > 2 && mentions(p, t)))
      .filter((s) => ![s.term, ...(s.aliases ?? [])].some((t) => mentions(cv, t)))
      .map((s) => s.term);
    if (unknown.length) out.push(`Not in your CV evidence bank: ${unknown.join(", ")}. Check before sending.`);
  }
  return out;
}

/* One build at a time: Word measures the page count, and two at once would
   fight over it. */
let queue: Promise<unknown> = Promise.resolve();

export function buildCvFromChat(opts: {
  jobId: string;
  profile: string;
  base?: string | null;
  model?: string | null;
}): Promise<CvBuildResult> {
  const next = queue.then(() => build(opts));
  queue = next.catch(() => undefined);
  return next;
}

async function build({
  jobId,
  profile: raw,
  base: wanted,
  model,
}: {
  jobId: string;
  profile: string;
  base?: string | null;
  model?: string | null;
}): Promise<CvBuildResult> {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: { id: true, title: true, company: true, track: true, description: true },
  });
  const profile = cleanProfile(raw);
  const words = profile.split(" ").filter(Boolean).length;
  /* The Other side has one CV, built for warehouse and workshop work. */
  let base: CvBase =
    job?.track === "OTHER" ? "other" : wanted && wanted in CV_BASE_FILES && wanted !== "other" ? (wanted as CvBase) : "general";
  const result: CvBuildResult = {
    ok: false, base, profileWords: words, filename: null, attachmentId: null,
    pages: null, fill: null, ats: null, missing: [], warnings: [], trimmed: [], error: null,
  };

  if (!job) return { ...result, error: "That job no longer exists." };
  if (words > CV_MAX_WORDS) {
    return {
      ...result,
      error: `The profile is ${words} words and the CV allows ${CV_MAX_WORDS}. Ask the model to shorten it to ${CV_MAX_WORDS} words or fewer, then build again.`,
    };
  }

  /* Their own base recipe; else their general one; else the built-in base -
     their CV template with only the profile paragraph changed. */
  let text = await readRepoFile(CV_BASE_FILES[base]);
  if (!text && base !== "general") {
    text = await readRepoFile(CV_BASE_FILES.general);
    if (text) result.base = base = "general";
  }
  const builtIn = !text;
  let baseRecipe: Recipe;
  try {
    baseRecipe = text ? (JSON.parse(text) as Recipe) : await builtInBase();
  } catch {
    return { ...result, error: `The base CV recipe ${CV_BASE_FILES[base]} is not valid JSON.` };
  }

  /* The merged recipe: the base, with this job's identity and paragraph. */
  const recipe: Recipe = Object.fromEntries(Object.entries(baseRecipe).filter(([k]) => !k.startsWith("_"))) as Recipe;
  const prefix = (baseRecipe.out ?? "CV.docx").replace(/_General.*$/i, "").replace(/\.docx$/i, "") || "CV";
  const company = job.company?.trim() || "Company";
  recipe._note_built_by =
    `The AI chat (${model ?? "unknown model"}) on ${new Date().toISOString().slice(0, 10)}: ` +
    `the PROFILE paragraph is the model's; everything else is ${builtIn ? "the CV template" : CV_BASE_FILES[base]} unchanged, ` +
    `with the skill groups ordered by how often the advert names their keywords.`;
  recipe.jobId = job.id;
  recipe.company = company;
  recipe.role = job.title;
  recipe.profile = profile;
  /* The ordinary CV file name - no model name in it (their instruction,
     2026-11-09: "AI_gemma_4_12b - Don't add like this into the files"). The
     model is recorded inside the recipe instead. A later build for the same
     job, from the chat or a session, replaces this one. */
  recipe.out = `${prefix}_${safe(company)}.docx`;

  /* Bold terms anchored on the old paragraph move to the new one, keeping
     only the terms it still contains - a missing bold term fails the build. */
  const oldStart = baseRecipe.profile ?? "";
  recipe.bold = (baseRecipe.bold ?? []).flatMap((b) => {
    if (!oldStart.startsWith(b.in)) return [b];
    const terms = b.terms.filter((t) => profile.includes(t)).slice(0, 2);
    return terms.length ? [{ in: profile.slice(0, 40), terms }] : [];
  });

  const order = orderForAdvert(baseRecipe, job.description ?? "");
  if (order) recipe.order = order;

  const dir = path.join(REPO_ROOT, "applications", slug(`${company} ${job.title}`) || job.id);
  await fs.mkdir(dir, { recursive: true });
  // Its own name, so it never overwrites a session's cv-recipe.json in the same folder.
  const recipePath = path.join(dir, "cv-recipe-chat.json");

  result.warnings = await warningsFor(profile, job.title);

  /*
   * Build, and if it runs over the page limit, trim and build again - the
   * recipe's short forms first (a long PUBLICATION entry swapped for its short
   * version), then, in the order CLAUDE.md sets for a CV that is too long,
   * CERTIFICATION, then the least relevant skills group. Their general CV sits at 88% of page two,
   * so a profile only a line longer than its own tips a block over (Gemma's
   * 75-word paragraph, 2026-11-09: three pages; without CERTIFICATION, two
   * pages at 87%). Nothing they wrote is reworded - trims only leave things out,
   * and the card says exactly what.
   */
  /* The built-in base knows nothing about the template's sections, so it has
     nothing it can safely leave out. */
  const trims = builtIn ? [] : trimSteps(recipe, job.description ?? "");
  let attempt = await runBuild(recipe, recipePath);
  while (attempt.overLength && trims.length) {
    const step = trims.shift()!;
    step.apply(recipe);
    result.trimmed.push(step.label);
    attempt = await runBuild(recipe, recipePath);
  }

  Object.assign(result, attempt.parsed);
  if (attempt.parsed.attachmentId) result.filename = recipe.out ?? null;

  if (attempt.overLength) {
    result.error =
      `The CV ran to ${result.pages} pages${result.trimmed.length ? " after trimming" : ", longer than your template"}, so it was not put on the job. ` +
      "Ask the model for a shorter profile paragraph - one or two sentences fewer - and build again.";
    return result;
  }
  if (attempt.code !== 0 || !result.attachmentId) {
    const lines = attempt.output.trim().split("\n").filter(Boolean);
    result.error = `The build did not finish: ${lines.slice(-3).join(" ").slice(0, 400) || "no output"}`;
    return result;
  }
  result.ok = true;
  return result;
}

/**
 * The base when the data folder has no recipe of its own (a new install): the
 * CV template exactly as they uploaded it, with only the profile paragraph
 * rewritten, and never longer than the template itself.
 */
async function builtInBase(): Promise<Recipe> {
  const { name } = await getProfile(prisma);
  return {
    company: "General",
    role: "General CV",
    profile: "",
    out: documentName(name, "CV", ""),
    maxPages: "template",
  };
}

/** One `cv:build` run, and what it said. */
async function runBuild(recipe: Recipe, recipePath: string) {
  await fs.writeFile(recipePath, JSON.stringify(recipe, null, 2) + "\n", "utf8");
  const run = await runScript("build-cv-docx", ["--recipe", recipePath], 300_000);
  const code = run.code;
  const output = plain(run.output);
  const parsed: Pick<CvBuildResult, "pages" | "fill" | "attachmentId" | "ats" | "missing"> = {
    pages: null, fill: null, attachmentId: null, ats: null, missing: [],
  };
  const pages = output.match(/(\d+) pages?, \d+ words, last page (-?\d+)% full/);
  if (pages) {
    parsed.pages = Number(pages[1]);
    parsed.fill = Number(pages[2]);
  }
  const att = output.match(/direct download: \/api\/attachments\/([A-Za-z0-9_-]+)/);
  if (att) parsed.attachmentId = att[1];
  const ats = output.match(/ATS ([\d.]+)\/100 - (.+?)(?:\s{2,}|\n|$)/);
  if (ats) parsed.ats = { score: Number(ats[1]), band: ats[2].trim() };
  const missing = output.match(/missing required: (.+)/);
  if (missing) parsed.missing = missing[1].split(",").map((s) => s.trim()).filter(Boolean);
  return { code, output, parsed, overLength: /Over the \d+-page limit/.test(output) };
}

/**
 * What can be shortened or left out to fit, least costly first:
 *  1. the recipe's short forms (2026-11-22, queue item 4) - the PUBLICATION
 *     entry's short version, say - so a long paragraph shrinks before a whole
 *     section goes. Their words: "that needs to have long and shorter version
 *     depending on the limit and even in this CV there could have been added
 *     certification section."
 *  2. CERTIFICATION, unless this CV already drops it;
 *  3. the skills group the advert names least - but never below three groups,
 *     which would stop it reading as a skills section.
 * Nothing is reworded: a short form is text the user (or a session, from the
 * evidence bank) wrote into the recipe in advance.
 */
function trimSteps(recipe: Recipe, advert: string): { label: string; apply: (r: Recipe) => void }[] {
  const steps: { label: string; apply: (r: Recipe) => void }[] = [];
  for (const sf of (recipe.shortForms as ShortForm[] | undefined) ?? []) {
    if (!sf?.label || !Array.isArray(sf.replace) || !sf.replace.length) continue;
    steps.push({
      label: `used the short form of ${sf.label}`,
      apply: (r) => {
        const ops = [...(((r.replace as { find: string; with: string }[] | undefined) ?? []))];
        for (const x of sf.replace) {
          const at = ops.findIndex((o) => o.find === x.find);
          if (at >= 0) ops[at] = { find: x.find, with: x.with };
          else ops.push({ find: x.find, with: x.with });
        }
        r.replace = ops;
      },
    });
  }
  const sections = (recipe.removeSections as string[] | undefined) ?? [];
  if (!sections.some((s) => s.toUpperCase() === "CERTIFICATION")) {
    steps.push({
      label: "left out the CERTIFICATION section",
      apply: (r) => {
        r.removeSections = [...(((r.removeSections as string[] | undefined) ?? [])), "CERTIFICATION"];
      },
    });
  }
  const groups = (recipe.skillGroups ?? []).filter((g) => g.keywords);
  const removed = new Set(((recipe.removeGroups as string[] | undefined) ?? []));
  const kept = groups.filter((g) => !removed.has(g.name) && !removed.has(g.rename ?? g.name));
  if (kept.length > 3) {
    const hay = normalise(advert);
    const hits = (g: Group) =>
      (g.keywords ?? "").split(",").map((k) => k.replace(/\(.*?\)/g, "").trim())
        .filter((k) => (k.length >= 3 || /^[A-Z0-9#+]{2}$/.test(k)) && mentions(hay, k)).length;
    // Fewest advert hits; on a tie, the one the CV lists last.
    const weakest = kept
      .map((g, i) => ({ g, i, h: hits(g) }))
      .sort((a, b) => a.h - b.h || b.i - a.i)[0].g;
    const shown = weakest.rename ?? weakest.name;
    steps.push({
      label: `left out the "${shown}" skills group, which the advert names least`,
      apply: (r) => {
        r.removeGroups = [...(((r.removeGroups as string[] | undefined) ?? [])), shown];
        r.order = r.order?.filter((n) => n !== shown && n !== weakest.name);
      },
    });
  }
  return steps;
}
