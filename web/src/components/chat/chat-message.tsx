"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, Bot, Check, Copy, Download, FileText, Loader2, Mail, NotebookPen, RotateCcw, Target, User,
} from "lucide-react";
import { NOTES_REPLACED } from "@/lib/app-events";
import { renderMarkdown } from "@/lib/markdown";
import {
  CV_BASES, CV_MAX_WORDS, findCvDraft, findScoreJson, splitThinking,
  type CvBuildResult, type CvDraft,
} from "@/lib/llm/catalog";
import type { PublicMessage } from "@/lib/llm/threads";
import { cn } from "@/lib/utils";


async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
}

function ActionButton({
  onClick,
  icon,
  label,
  done,
  busy,
  title,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  done?: string | null;
  busy?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      title={title}
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-chip px-1.5 text-2xs transition disabled:opacity-60",
        done ? "text-emerald-300" : "text-fg-faint hover:bg-white/5 hover:text-fg-muted",
      )}
    >
      {busy ? <Loader2 size={11} className="animate-spin" /> : done ? <Check size={11} /> : icon}
      {done ?? label}
    </button>
  );
}

/** Thinking, folded away. Open it to see how the answer was reached. */
function Thinking({ text, live }: { text: string; live?: boolean }) {
  if (!text.trim()) return null;
  /* An agent (lib/agents/chat-agent.ts) logs each tool call here as "Tool: ...". */
  const tools = (text.match(/^Tool: /gm) ?? []).length;
  const label = tools
    ? `${live ? "Working" : "Worked"} - ${tools} tool call${tools === 1 ? "" : "s"}`
    : "Thinking";
  return (
    <details className="group mb-2 rounded-control border border-line bg-surface-2/60 px-3 py-1.5" open={live}>
      <summary className="cursor-pointer select-none text-2xs text-fg-faint marker:text-fg-faint">
        {live ? `${label}...` : label}
      </summary>
      <p className="mt-1.5 max-h-64 overflow-y-auto whitespace-pre-wrap text-2xs leading-relaxed text-fg-subtle">
        {text}
      </p>
    </details>
  );
}

export function AssistantBody({ content, thinking, live }: { content: string; thinking?: string | null; live?: boolean }) {
  const split = useMemo(() => splitThinking(content), [content]);
  const html = useMemo(() => renderMarkdown(split.answer), [split.answer]);
  const thoughts = [thinking ?? "", split.thinking].filter(Boolean).join("\n\n");
  return (
    <>
      <Thinking text={thoughts} live={live && !split.answer} />
      {split.answer ? (
        <div className="prose-jd chat-prose" dangerouslySetInnerHTML={{ __html: html }} />
      ) : live ? (
        <p className="flex items-center gap-2 text-xs text-fg-faint">
          <Loader2 size={12} className="animate-spin" /> {thoughts ? "Thinking" : "Waiting for the model"}...
        </p>
      ) : null}
    </>
  );
}

const STATUS_NOTE: Record<string, string> = {
  stopped: "Stopped",
  cut: "Cut off at the length limit",
  error: "Failed",
};

/**
 * The Word CV made from a reply - 2026-11-09, their words: "the entire process
 * should be automated". A reply that has just arrived is built straight away;
 * an older one (opened later, or written before this existed) gets a button.
 * The build is `cv:build` on their own template with only the PROFILE swapped,
 * so it lands on the job as the CV, ATS-scored, exactly like a session's.
 */
function CvCard({
  jobId,
  draft,
  model,
  auto,
}: {
  jobId: string;
  draft: CvDraft;
  model: string | null;
  auto: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "building" | "done">("idle");
  const [res, setRes] = useState<CvBuildResult | null>(null);
  /* When the last attempt finished. A retry that comes back with the same
     answer looked like a button that did nothing (2026-11-09). */
  const [at, setAt] = useState<string | null>(null);
  const started = useRef(false);
  const words = draft.profile.split(/\s+/).filter(Boolean).length;
  const over = words > CV_MAX_WORDS;
  const baseLabel = draft.base && draft.base in CV_BASES ? CV_BASES[draft.base as keyof typeof CV_BASES] : null;

  const build = useCallback(async () => {
    setState("building");
    setRes(null);
    try {
      const r = await fetch(`/api/jobs/${jobId}/cv`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: draft.profile, base: draft.base, model }),
      });
      const j = (await r.json()) as CvBuildResult & { error?: string };
      setRes(j);
      if (j.ok) router.refresh();
    } catch (err) {
      setRes({
        ok: false, base: draft.base ?? "general", profileWords: words, filename: null, attachmentId: null,
        pages: null, fill: null, ats: null, missing: [], warnings: [], trimmed: [],
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setState("done");
      setAt(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    }
  }, [jobId, draft.profile, draft.base, model, router, words]);

  useEffect(() => {
    if (auto && !over && !started.current) {
      started.current = true;
      void build();
    }
  }, [auto, over, build]);

  const atsTone = res?.ats ? (res.ats.score >= 75 ? "text-emerald-300" : res.ats.score >= 65 ? "text-amber-300" : "text-red-300") : "";

  return (
    <div className="mt-3 space-y-1.5 rounded-control border border-accent/30 bg-accent/[0.06] px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <FileText size={13} className="text-accent" aria-hidden />
        {state === "building" ? (
          <span className="flex items-center gap-1.5 text-xs text-fg-muted">
            <Loader2 size={12} className="animate-spin" aria-hidden />
            Building the Word CV from your template - Word is measuring the pages, then the ATS check. About a minute.
          </span>
        ) : res?.ok ? (
          <span className="text-xs text-fg-muted">
            <span className="font-medium text-emerald-300">Word CV built</span>
            {res.pages != null && <> · {res.pages} page{res.pages === 1 ? "" : "s"}, last page {res.fill}% full</>}
            {res.ats && (
              <>
                {" "}· ATS <span className={cn("font-semibold tabular-nums", atsTone)}>{res.ats.score.toFixed(0)}</span>/100 {res.ats.band}
              </>
            )}
          </span>
        ) : (
          <span className="text-xs text-fg-muted">
            {draft.from === "json" ? "A CV profile for this job" : "This reply wrote a CV - its PROFILE paragraph can be built into your template"}
            {" "}({words} word{words === 1 ? "" : "s"}{over ? `, over the ${CV_MAX_WORDS} limit` : ""}
            {baseLabel ? `, on ${baseLabel}` : ""}).
          </span>
        )}

        {res?.ok && res.attachmentId ? (
          <span className="ml-auto flex items-center gap-1">
            <a
              href={`/api/attachments/${res.attachmentId}?download`}
              className="inline-flex items-center gap-1 rounded-chip bg-accent px-2 py-0.5 text-2xs font-semibold text-[#06121f] hover:bg-accent-soft"
            >
              <Download size={11} aria-hidden /> Download .docx
            </a>
            <button
              type="button"
              onClick={() => void build()}
              className="rounded-chip px-2 py-0.5 text-2xs text-fg-subtle ring-1 ring-inset ring-line hover:text-fg"
              title="Build it again from this paragraph"
            >
              Rebuild
            </button>
          </span>
        ) : state !== "building" ? (
          <button
            type="button"
            disabled={over}
            onClick={() => void build()}
            title={over ? `Ask the model to cut the paragraph to ${CV_MAX_WORDS} words first` : "Build the Word CV from your template with this paragraph"}
            className="ml-auto rounded-chip px-2 py-0.5 text-2xs font-medium text-accent-soft ring-1 ring-inset ring-accent/40 hover:bg-accent/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {res ? "Try the build again" : "Build the Word CV"}
          </button>
        ) : null}
      </div>

      {over && !res && (
        <p className="text-2xs text-amber-200">
          The CV template allows {CV_MAX_WORDS} words. Ask: <em>Shorten the profile to {CV_MAX_WORDS} words and give the json block again.</em>
        </p>
      )}
      {res && !res.ok && res.error && (
        <p role="alert" className="text-2xs leading-snug text-red-200">
          {res.error}
          {at && <span className="text-fg-faint"> (tried at {at})</span>}
        </p>
      )}
      {res && res.trimmed.length > 0 && (
        <p className="text-2xs leading-snug text-fg-subtle">
          To keep it to two pages the app {res.trimmed.join(", then ")}. Nothing was reworded.
        </p>
      )}
      {res?.warnings.map((w) => (
        <p key={w} className="flex items-start gap-1 text-2xs leading-snug text-amber-200">
          <AlertTriangle size={11} className="mt-px shrink-0" aria-hidden /> {w}
        </p>
      ))}
      {res?.ok && res.missing.length > 0 && (
        <p className="text-2xs leading-snug text-fg-subtle">
          The advert asks for, and the CV never says: {res.missing.join(", ")}. Add only what you can evidence.
        </p>
      )}
      {res?.ok && (
        <p className="text-2xs text-fg-faint">
          On the job now as {res.filename} - the CV button and Files{at ? `, built at ${at}` : ""}. Everything except the
          PROFILE is your template{res.trimmed.length ? ", less what is listed above" : ", unchanged"}.
        </p>
      )}
    </div>
  );
}

/**
 * One message. A reply in a chat about a job carries the actions that put it
 * to work: into the job's notes, in as the cover letter, or - when it holds the
 * rubric's JSON - onto the job as its fit score.
 */
export function ChatMessageView({
  m,
  question,
  jobId,
  jobLabel,
  isLast,
  busy,
  fresh = false,
  onRegenerate,
}: {
  m: PublicMessage;
  /** The question this reply answers - the title it is saved under. */
  question?: string;
  jobId: string | null;
  jobLabel: string | null;
  isLast: boolean;
  busy: boolean;
  /** Arrived just now, in this window - a CV in it is built without asking. */
  fresh?: boolean;
  onRegenerate: () => void;
}) {
  const router = useRouter();
  const [done, setDone] = useState<Record<string, string>>({});
  const [working, setWorking] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [confirmScore, setConfirmScore] = useState(false);

  const answer = useMemo(() => splitThinking(m.content).answer, [m.content]);
  const score = useMemo(() => (jobId && m.role === "ASSISTANT" ? findScoreJson(answer) : null), [answer, jobId, m.role]);
  const cv = useMemo(
    () => (jobId && m.role === "ASSISTANT" && m.status === "ok" ? findCvDraft(answer) : null),
    [answer, jobId, m.role, m.status],
  );

  if (m.role === "USER") {
    return (
      <div className="flex justify-end gap-2.5">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-panel rounded-tr-chip bg-accent/12 px-3.5 py-2.5 text-base leading-relaxed text-fg ring-1 ring-inset ring-accent/25">
          {m.content}
        </div>
        <span className="mt-1 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/5 text-fg-subtle">
          <User size={12} aria-hidden />
        </span>
      </div>
    );
  }

  async function run(key: string, fn: () => Promise<string>) {
    setWorking(key);
    setFailure(null);
    try {
      const msg = await fn();
      setDone((d) => ({ ...d, [key]: msg }));
    } catch (err) {
      setFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setWorking(null);
    }
  }

  const saveNote = () =>
    run("note", async () => {
      const res = await fetch(`/api/jobs/${jobId}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          markdown: answer,
          title: question ? `AI chat - ${question.replace(/\s+/g, " ").slice(0, 80)}` : "AI chat",
          source: m.model ?? undefined,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not save to the notes.");
      window.dispatchEvent(new CustomEvent(NOTES_REPLACED, { detail: { saveUrl: `/api/jobs/${jobId}`, notesJson: j.notesJson } }));
      return "Saved to notes";
    });

  const saveLetter = () =>
    run("letter", async () => {
      const res = await fetch(`/api/jobs/${jobId}/documents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "cover-letter",
          title: `Cover letter${jobLabel ? ` - ${jobLabel}` : ""}`,
          content: answer,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not save the letter.");
      router.refresh();
      return `Saved as cover letter v${j.document?.version ?? 1}`;
    });

  const applyScore = () =>
    run("score", async () => {
      const res = await fetch(`/api/jobs/${jobId}/score`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score, model: m.model ?? undefined }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Could not apply the score.");
      setConfirmScore(false);
      router.refresh();
      const note =
        j.fitScore < j.modelScore
          ? ` (the six dimensions add up to ${j.weighted}, lower than the ${j.modelScore} it gave, so the lower one is kept)`
          : "";
      return `Score applied: ${j.fitScore.toFixed(1)} ${j.verdict}${note}`;
    });

  const secs = m.durationMs ? `${(m.durationMs / 1000).toFixed(1)}s` : null;
  const tokens =
    m.inputTokens != null || m.outputTokens != null
      ? `${m.inputTokens ?? "?"} in · ${m.outputTokens ?? "?"} out`
      : null;

  return (
    <div className="flex gap-2.5">
      <span className="mt-1 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
        <Bot size={12} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <AssistantBody content={m.content} thinking={m.thinking} />

        {m.status !== "ok" && (
          <p
            role={m.status === "error" ? "alert" : undefined}
            className={cn(
              "mt-2 flex items-start gap-1.5 rounded-control px-2.5 py-1.5 text-xs leading-snug",
              m.status === "error" ? "bg-red-500/10 text-red-200" : "bg-amber-500/10 text-amber-200",
            )}
          >
            <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />
            <span>
              <span className="font-medium">{STATUS_NOTE[m.status] ?? m.status}.</span> {m.error}
            </span>
          </p>
        )}

        {score && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-control border border-accent/30 bg-accent/[0.06] px-3 py-2">
            <Target size={13} className="text-accent" aria-hidden />
            <span className="text-xs text-fg-muted">
              This reply holds a score of <span className="font-semibold text-fg">{Number(score.fitScore).toFixed(1)}</span>.
            </span>
            {done.score ? (
              <span className="text-xs text-emerald-300">{done.score}</span>
            ) : confirmScore ? (
              <>
                <span className="text-xs text-fg-subtle">Write it onto the job, replacing any score there?</span>
                <button
                  type="button"
                  onClick={applyScore}
                  disabled={working === "score"}
                  className="rounded-chip bg-accent px-2 py-0.5 text-2xs font-semibold text-[#06121f] hover:bg-accent-soft"
                >
                  {working === "score" ? "Applying..." : "Yes, apply"}
                </button>
                <button type="button" onClick={() => setConfirmScore(false)} className="text-2xs text-fg-faint hover:text-fg-muted">
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmScore(true)}
                className="ml-auto rounded-chip px-2 py-0.5 text-2xs font-medium text-accent-soft ring-1 ring-inset ring-accent/40 hover:bg-accent/10"
              >
                Apply score to the job
              </button>
            )}
          </div>
        )}

        {cv && jobId && <CvCard jobId={jobId} draft={cv} model={m.model} auto={fresh} />}

        {answer.trim() && (
          <div className="mt-1.5 flex flex-wrap items-center gap-0.5">
            <ActionButton
              icon={<Copy size={11} />}
              label="Copy"
              done={done.copy}
              onClick={() => run("copy", async () => (await copyText(answer), "Copied"))}
            />
            {jobId && (
              <>
                <ActionButton
                  icon={<NotebookPen size={11} />}
                  label="Save to notes"
                  title="Append this reply to the job's notes, under a rule, like note:add"
                  done={done.note}
                  busy={working === "note"}
                  onClick={saveNote}
                />
                <ActionButton
                  icon={<Mail size={11} />}
                  label="Save as cover letter"
                  title="Store this reply as the job's cover letter (a new version if one exists)"
                  done={done.letter}
                  busy={working === "letter"}
                  onClick={saveLetter}
                />
              </>
            )}
            {isLast && (
              <ActionButton icon={<RotateCcw size={11} />} label="Try again" busy={busy} onClick={onRegenerate} />
            )}
            <span className="ml-auto truncate pl-2 text-2xs text-fg-faint">
              {[m.model, tokens, secs].filter(Boolean).join(" · ")}
            </span>
          </div>
        )}
        {!answer.trim() && isLast && m.status !== "ok" && (
          <div className="mt-1.5">
            <ActionButton icon={<RotateCcw size={11} />} label="Try again" busy={busy} onClick={onRegenerate} />
          </div>
        )}
        {failure && <p className="mt-1 text-2xs text-red-300">{failure}</p>}
      </div>
    </div>
  );
}
