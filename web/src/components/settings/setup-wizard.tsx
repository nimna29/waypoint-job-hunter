"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRight, Check, CircleAlert, CircleCheck, FileText, FileUp, Loader2, Save, Sparkles, Wand2,
} from "lucide-react";
import { Button, Chip, Panel, buttonClass } from "@/components/ui";
import { ProgressLink } from "@/components/navigation-progress";
import { ProfileForm } from "@/components/settings/profile-form";
import { SearchSettingsForm } from "@/components/settings/search-settings-form";
import { BackupFolderSetting } from "@/components/settings/storage-paths";
import type { PathsReport } from "@/lib/paths-report";
import type { Profile } from "@/lib/profile";
import type { Home } from "@/lib/home";
import {
  SETUP_FILES, placeholdersLeft, type OptionalStepId, type SetupFileKey, type SetupStatus, type StepId,
} from "@/lib/setup-shared";
import { cn } from "@/lib/utils";

/**
 * Settings > Setup - the step-by-step first run. Added 2026-11-22.
 *
 * Every step can be opened in any order and done again later; a step is ticked
 * from what the server finds (lib/setup.ts), not from having clicked through
 * it, so a file written by hand or a template chosen under Storage & folders
 * ticks here too. Drafts of the text steps live in this component, so
 * moving between steps never loses typing.
 */

export type SetupFileInitial = { text: string; source: "disk" | "vault" | "none" };
export type ProviderSummary = {
  id: string;
  name: string;
  model: string | null;
  local: boolean;
  contextWindow: number | null;
  usable: boolean;
};

type Step = { id: StepId | "done"; title: string; blurb: string; optional?: boolean };

const STEPS: Step[] = [
  { id: "you", title: "You", blurb: "Your name, for the header and every file the app saves." },
  { id: "search", title: "Where you search", blurb: "Your country, your area and the job titles to look for." },
  { id: "cv", title: "Your CV", blurb: "Your Word CV - tailored CVs are edited inside it." },
  { id: "evidence", title: "CV evidence bank", blurb: "Every claim you can defend at interview." },
  { id: "rules", title: "What you can apply for", blurb: "Right to work, places, and the jobs to rule out." },
  { id: "other", title: "Other jobs", blurb: "A second line of work outside your career, if you want one.", optional: true },
  { id: "voice", title: "Writing voice", blurb: "How your letters and messages should sound.", optional: true },
  { id: "ai", title: "AI model", blurb: "What needs one, and how capable it has to be." },
  { id: "backups", title: "Backups", blurb: "Where your backups go." },
  { id: "done", title: "Done", blurb: "What to do next." },
];

const FILE_STEPS: Record<SetupFileKey, { intro: string; why: string }> = {
  evidence: {
    intro:
      "Everything you have done that an employer might care about - jobs, study, projects, skills, certificates - with the detail: what you did yourself, the tools, the numbers, the dates. It is longer than any CV.",
    why: "The AI may only claim what is written here. A tailored CV or letter is only as good as this file, and an invented claim fails at interview.",
  },
  rules: {
    intro:
      "The facts that decide whether a job is worth your time: your right to work, where you will work, the roles you want, and the hard limits that rule a job out.",
    why: "The AI reads this before it scores a job or writes for you, so it does not recommend a job you cannot take. Three limits are also switches under Settings - Profile (security clearance, a driving licence, a minimum fit for remote jobs abroad): tick them there and a job that breaks one is refused at import, before it reaches your board.",
  },
  other: {
    intro:
      "The board has two sides: your career (IT), and Other jobs - work outside it you would also take, such as warehouse, production, retail or hospitality. This is the brief for that side: what you can evidence, the jobs you want, the limits and the pay.",
    why: "Optional. Only needed if you use the Other side. The AI reads it, with your candidate profile, before it scores a job there.",
  },
  voice: {
    intro: "How your CVs, letters and messages should sound, and a sample of your own writing for the AI to match.",
    why: "Optional. Without it the writing is correct but generic; with it, it sounds like you.",
  },
};

const NOTICE = {
  ok: "text-emerald-300",
  bad: "text-red-300",
  warn: "text-amber-300",
} as const;

function Notice({ tone, children }: { tone: keyof typeof NOTICE; children: React.ReactNode }) {
  return (
    <p className={cn("mt-2 flex items-start gap-1.5 text-xs", NOTICE[tone])}>
      {tone === "ok" ? <CircleCheck size={13} className="mt-px shrink-0" aria-hidden /> : <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />}
      <span>{children}</span>
    </p>
  );
}

export function SetupWizard({
  status,
  profile,
  home,
  files,
  template,
  providers,
  paths,
  initialStep,
}: {
  status: SetupStatus;
  profile: Profile;
  home: Home;
  files: Record<SetupFileKey, SetupFileInitial>;
  template: { path: string; exists: boolean };
  providers: ProviderSummary[];
  paths: PathsReport;
  initialStep: StepId | "done";
}) {
  const router = useRouter();
  const [step, setStep] = useState<StepId | "done">(initialStep);
  const [cvText, setCvText] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<SetupFileKey, string>>({
    evidence: files.evidence.text,
    rules: files.rules.text,
    other: files.other.text,
    voice: files.voice.text,
  });
  const [drafts, setDrafts] = useState<Record<SetupFileKey, string>>(saved);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const index = STEPS.findIndex((s) => s.id === step);
  const current = STEPS[index];
  const unsaved = (k: SetupFileKey) => drafts[k] !== saved[k];

  // The step is in the address, so a refresh or a link from the Guide lands on it.
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("step", step);
    window.history.replaceState(null, "", url);
  }, [step]);

  function go(id: StepId | "done") {
    setStep(id);
    // Move the reader to the new step's heading, not the top of the page.
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  async function confirm(id: OptionalStepId) {
    await fetch("/api/settings/setup", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: id }),
    });
    router.refresh();
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Setup steps" className="min-w-0">
        <p className="mb-2 text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle">
          {status.count} of {status.total} done
        </p>
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${(status.count / status.total) * 100}%` }} />
        </div>
        <ol className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
          {STEPS.map((s, i) => {
            const done = s.id !== "done" && status.done[s.id];
            const active = s.id === step;
            const dirty = s.id in SETUP_FILES && unsaved(s.id as SetupFileKey);
            return (
              <li key={s.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => go(s.id)}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-control px-2.5 py-1.5 text-left text-sm transition",
                    active ? "bg-surface-2 text-fg ring-1 ring-inset ring-line" : "text-fg-muted hover:bg-white/5 hover:text-fg",
                  )}
                >
                  <span
                    className={cn(
                      "grid h-5 w-5 shrink-0 place-items-center rounded-full text-2xs font-semibold",
                      done ? "bg-emerald-500/20 text-emerald-300" : "bg-white/5 text-fg-subtle",
                    )}
                  >
                    {done ? <Check size={12} aria-label="done" /> : i + 1}
                  </span>
                  <span className="truncate">{s.title}</span>
                  {s.optional && !done && <span className="text-2xs text-fg-faint">optional</span>}
                  {dirty && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" title="Not saved" />}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="setup-step-title" className="min-w-0 space-y-4">
        <header>
          <p className="text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle">
            Step {index + 1} of {STEPS.length}
            {current.optional ? " - optional" : ""}
          </p>
          <h2 id="setup-step-title" ref={headingRef} tabIndex={-1} className="mt-0.5 text-lg font-semibold tracking-tight text-fg outline-none">
            {current.title}
          </h2>
          <p className="text-sm text-fg-subtle">{current.blurb}</p>
        </header>

        {step === "you" && <ProfileForm initial={profile} />}

        {step === "search" && <SearchSettingsForm initial={home} />}

        {step === "cv" && (
          <CvStep
            template={template}
            onText={(t) => setCvText(t)}
            onNext={() => go("evidence")}
            hasText={!!cvText}
          />
        )}

        {step in SETUP_FILES && (() => {
          const key = step as SetupFileKey;
          return (
          <FileStep
            key={key}
            fileKey={key}
            source={files[key].source}
            text={drafts[key]}
            savedText={saved[key]}
            cvText={key === "evidence" ? cvText : null}
            onChange={(t) => setDrafts((d) => ({ ...d, [key]: t }))}
            onSaved={(t) => {
              setSaved((s) => ({ ...s, [key]: t }));
              setDrafts((d) => ({ ...d, [key]: t }));
              router.refresh();
            }}
            onSkip={
              key === "voice"
                ? () => confirm("voice").then(() => go("ai"))
                : key === "other"
                  ? () => confirm("other").then(() => go("voice"))
                  : undefined
            }
            skipLabel={key === "other" ? "I only want jobs in my career" : undefined}
          />
          );
        })()}

        {step === "ai" && <AiStep providers={providers} done={status.done.ai} onWithout={() => confirm("ai").then(() => go("backups"))} />}

        {step === "backups" && (
          <>
            <BackupFolderSetting initial={paths} />
            {!status.done.backups && (
              <Panel title="Or keep the default">
                <p className="text-sm text-fg-muted">
                  Backups stay inside the app&apos;s data folder, on this computer only. You can change this at any
                  time under Settings, Storage &amp; folders.
                </p>
                <Button className="mt-3" onClick={() => confirm("backups").then(() => go("done"))}>
                  <Check size={14} aria-hidden /> Keep the default folder
                </Button>
              </Panel>
            )}
          </>
        )}

        {step === "done" && <DoneStep status={status} onGo={go} />}

        <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
          <Button variant="ghost" disabled={index === 0} onClick={() => go(STEPS[index - 1].id)}>
            <ArrowLeft size={14} aria-hidden /> Back
          </Button>
          {index < STEPS.length - 1 && (
            <Button variant={current.id !== "done" && status.done[current.id as StepId] ? "primary" : "secondary"} onClick={() => go(STEPS[index + 1].id)}>
              {current.id !== "done" && status.done[current.id as StepId] ? "Next" : "Skip for now"} <ArrowRight size={14} aria-hidden />
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ the CV */

function CvStep({
  template,
  onText,
  onNext,
  hasText,
}: {
  template: { path: string; exists: boolean };
  onText: (text: string) => void;
  onNext: () => void;
  hasText: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: keyof typeof NOTICE; text: string } | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setMsg(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const r = await fetch("/api/settings/setup/cv", { method: "POST", body });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "The upload failed.");
      if (j.text) onText(j.text);
      const parts: string[] = [];
      if (j.template) parts.push(`${j.name} is now your CV template.`);
      else parts.push(`Read the text of ${j.name}. Tailored CVs need your CV as a Word .docx - upload that too when you have it.`);
      if (j.kept) parts.push(`The template you had before is kept beside it as ${j.kept}.`);
      const extra = [j.note, j.tailor].filter(Boolean);
      setMsg({ tone: j.template && !extra.length ? "ok" : "warn", text: [...parts, ...extra].join(" ") });
      router.refresh();
    } catch (e) {
      setMsg({ tone: "bad", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <Panel title="Upload your CV" icon={<FileUp size={13} className="text-accent" aria-hidden />}>
      <p className="text-sm text-fg-muted">
        Upload the CV you send today, as a <strong className="font-medium text-fg">Word .docx</strong>. It
        becomes your template: when the app tailors a CV for a job it edits the text inside your own file and
        keeps your fonts, layout and page setup, and cover letters borrow the same look. A PDF works too, but
        only to read its text for the next step.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-fg-subtle">Template:</span>
        {template.exists ? (
          <>
            <code className="min-w-0 break-all text-fg">{template.path}</code>
            <Chip>In use</Chip>
          </>
        ) : (
          <span className="text-amber-300">none yet</span>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
          className="sr-only"
          id="setup-cv-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
          }}
        />
        <label htmlFor="setup-cv-file" className={buttonClass("primary", "md", busy ? "pointer-events-none opacity-50" : "cursor-pointer")}>
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FileUp size={14} aria-hidden />}
          {template.exists ? "Upload a new CV" : "Choose your CV"}
        </label>
        {hasText && (
          <Button onClick={onNext}>
            Start the evidence bank from it <ArrowRight size={14} aria-hidden />
          </Button>
        )}
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <p className="mt-3 text-2xs text-fg-subtle">
        Already keep your CV somewhere else? Point to it under Settings, Storage &amp; folders instead.
      </p>
    </Panel>
  );
}

/* ---------------------------------------------------------- the text files */

function FileStep({
  fileKey,
  source,
  text,
  savedText,
  cvText,
  onChange,
  onSaved,
  onSkip,
  skipLabel,
}: {
  fileKey: SetupFileKey;
  source: SetupFileInitial["source"];
  text: string;
  savedText: string;
  cvText: string | null;
  onChange: (t: string) => void;
  onSaved: (t: string) => void;
  onSkip?: () => void;
  skipLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [msg, setMsg] = useState<{ tone: keyof typeof NOTICE; text: string } | null>(null);
  const { intro, why } = FILE_STEPS[fileKey];
  const { path, starter } = SETUP_FILES[fileKey];
  const dirty = text !== savedText;
  const left = placeholdersLeft(text);
  const cvIn = !!cvText && text.includes(cvText.slice(0, 200));

  /** A first draft from the CV by the user's own AI model - never saved until they press Save. */
  async function draft() {
    setDrafting(true);
    setMsg(null);
    try {
      const r = await fetch("/api/settings/setup/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cvText ? { cvText } : {}),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "The draft could not be written.");
      const blank = !text.trim() || text.trim() === starter.trim();
      onChange(
        blank
          ? j.draft
          : text.trimEnd() + "\n\n## Drafted by AI from your CV - merge it into the sections above, then delete this heading\n\n" + j.draft,
      );
      setMsg({
        tone: "warn",
        text: `Drafted by ${j.by}. Read every line before you save: it may only use what your CV says, and anything in [square brackets] is still yours to fill in.`,
      });
    } catch (e) {
      setMsg({ tone: "bad", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setDrafting(false);
    }
  }

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/settings/setup/file/${fileKey}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save.");
      onSaved(j.text);
      setMsg({ tone: "ok", text: `Saved to ${path}.` });
    } catch (e) {
      setMsg({ tone: "bad", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title={path}
      icon={<FileText size={13} className="text-accent" aria-hidden />}
      action={source === "vault" && !dirty ? <span className="text-2xs text-fg-faint">from the copy in the database</span> : undefined}
    >
      <p className="text-sm text-fg-muted">{intro}</p>
      <p className="mt-1 text-xs text-fg-subtle">{why}</p>

      {(!text.trim() || fileKey === "evidence") && (
        <div className="mt-3 flex flex-wrap gap-2">
          {fileKey === "evidence" && (
            <Button onClick={() => void draft()} disabled={drafting || busy}>
              {drafting ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Sparkles size={14} aria-hidden />}
              {drafting ? "Drafting - this can take a minute..." : "Draft it with AI from my CV"}
            </Button>
          )}
          {!text.trim() && (
            <Button onClick={() => onChange(starter)}>
              <Wand2 size={14} aria-hidden /> Start from the example
            </Button>
          )}
          {cvText && fileKey === "evidence" && !cvIn && (
            <Button
              onClick={() =>
                onChange(
                  (text.trim() ? text.trimEnd() + "\n\n" : "") +
                    "## From your CV - sort this into the sections above, then delete this heading\n\n" +
                    cvText,
                )
              }
            >
              <FileUp size={14} aria-hidden /> Add the text of your CV
            </Button>
          )}
        </div>
      )}

      <textarea
        value={text}
        onChange={(e) => onChange(e.target.value)}
        spellCheck
        aria-label={path}
        placeholder="Start from the example, or write your own."
        className="mt-3 h-[28rem] w-full resize-y rounded-control border border-line bg-surface-2 p-3 font-mono text-xs leading-relaxed text-fg placeholder:text-fg-faint focus:border-accent/60 focus:outline-none"
      />

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy || !dirty || !text.trim()} onClick={save}>
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />} Save
        </Button>
        {onSkip && !dirty && (
          <Button variant="ghost" onClick={onSkip}>
            {skipLabel ?? "Leave it for now"}
          </Button>
        )}
        {left > 0 && (
          <span className="text-2xs text-amber-300">
            {left} example {left === 1 ? "line" : "lines"} still in [square brackets]
          </span>
        )}
        {dirty && <span className="text-2xs text-fg-subtle">Not saved yet</span>}
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </Panel>
  );
}

/* ------------------------------------------------------------------ the AI */

const TIERS: { title: string; body: string }[] = [
  {
    title: "No model needed",
    body:
      "The board, the pipeline, notes, contacts and research, the ATS check on a CV, practice decks, backups, and building a CV or letter from a recipe that is already written.",
  },
  {
    title: "Any model - a small one on this computer is fine",
    body:
      "Quick questions in Chat about the board or one job, with the advert and your candidate profile attached. Rewording a short message.",
  },
  {
    title: "A capable model",
    body:
      "Scoring how well a job fits you, the tailored profile paragraph of a CV, cover letters and application answers. These read your CV evidence bank and writing voice - often tens of thousands of tokens together - so the model needs a large context window (64k tokens or more) and has to write well. A hosted model from Anthropic, OpenAI or Google is the safe choice; most models small enough to run on a laptop are not up to it, and the app leaves the evidence bank out of their chats.",
  },
];

/** Big enough for the tasks that read the evidence bank - see TIERS. */
const capable = (p: ProviderSummary) => !p.local && (p.contextWindow ?? 0) >= 64_000;

function AiStep({ providers, done, onWithout }: { providers: ProviderSummary[]; done: boolean; onWithout: () => void }) {
  const usable = providers.filter((p) => p.usable);
  return (
    <>
      <Panel title="What needs a model" icon={<Sparkles size={13} className="text-accent" aria-hidden />}>
        <ul className="space-y-3">
          {TIERS.map((t, i) => (
            <li key={t.title} className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/5 text-2xs font-semibold text-fg-subtle">{i + 1}</span>
              <div>
                <p className="text-sm font-medium text-fg">{t.title}</p>
                <p className="text-xs leading-relaxed text-fg-muted">{t.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        title="Your models"
        action={
          <ProgressLink href="/settings/ai" className={buttonClass("secondary", "sm")}>
            {usable.length ? "Manage" : "Connect a model"} <ArrowRight size={12} aria-hidden />
          </ProgressLink>
        }
      >
        {usable.length === 0 ? (
          <p className="text-sm text-fg-muted">
            Nothing connected yet. Add one under Settings, AI models - an API key, or a model running on this
            computer through Ollama or LM Studio.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {usable.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="font-medium text-fg">{p.name}</span>
                {p.model && <code className="text-xs text-fg-subtle">{p.model}</code>}
                <span className="text-2xs text-fg-faint">
                  {p.local ? "on this computer" : "hosted"}
                  {p.contextWindow ? ` - ${Math.round(p.contextWindow / 1000)}k context` : ""}
                </span>
                <span className={cn("ml-auto text-2xs", capable(p) ? "text-emerald-300" : "text-amber-300")}>
                  {capable(p) ? "Big enough for every task, if it writes well" : "Quick questions only"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {!done && (
          <Button variant="ghost" size="sm" className="mt-3" onClick={onWithout}>
            Carry on without a model for now
          </Button>
        )}
      </Panel>
    </>
  );
}

/* ---------------------------------------------------------------- the end */

function DoneStep({ status, onGo }: { status: SetupStatus; onGo: (id: StepId) => void }) {
  const left = STEPS.filter((s) => s.id !== "done" && !status.done[s.id as StepId]);
  return (
    <Panel title={status.complete ? "All set" : `${left.length} still to do`}>
      {status.complete ? (
        <p className="text-sm text-fg-muted">
          Everything is in place. Every answer can be changed later - come back here from Settings, Setup.
        </p>
      ) : (
        <>
          <p className="text-sm text-fg-muted">The app works without these, but does more with them:</p>
          <ul className="mt-2 space-y-1">
            {left.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => onGo(s.id as StepId)} className="text-sm text-accent hover:underline">
                  {s.title}
                </button>
                <span className="text-xs text-fg-subtle"> - {s.blurb}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <ProgressLink href="/" className={buttonClass("primary")}>
          Go to the dashboard <ArrowRight size={14} aria-hidden />
        </ProgressLink>
        <ProgressLink href="/settings/guide" className={buttonClass("secondary")}>
          Read the Guide
        </ProgressLink>
      </div>
    </Panel>
  );
}
