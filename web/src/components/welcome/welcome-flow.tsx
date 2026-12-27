"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArchiveRestore, ArrowLeft, ArrowRight, Check, FileUp, Loader2 } from "lucide-react";
import { Button, buttonClass } from "@/components/ui";
import { Logo, LogoWithName } from "@/components/logo";
import {
  Note, WhereFields, WorkFields, draftProblem, saveSearch, titlesOf, toDraft, type SearchDraft,
} from "@/components/settings/search-fields";
import { isCountryCode } from "@/lib/countries";
import { coverageFor } from "@/lib/harvest-plan";
import { countryText, type Home } from "@/lib/home";
import type { Profile } from "@/lib/profile";
import type { SourceKeyStatus } from "@/lib/source-key-info";
import { SourceKeysForm } from "@/components/settings/source-keys-form";
import { cn } from "@/lib/utils";

const STEPS = [
  { id: "start", title: "Welcome to Waypoint" },
  { id: "you", title: "Who are you?" },
  { id: "where", title: "Where do you want to work?" },
  { id: "work", title: "What work are you looking for?" },
  { id: "keys", title: "Turn on the daily search" },
  { id: "cv", title: "Add your CV" },
  { id: "done", title: "You are ready" },
] as const;
type Id = (typeof STEPS)[number]["id"];

const INPUT =
  "h-9 w-full rounded-control border border-line bg-surface-2 px-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-accent/60 focus:outline-none";
const DAILY_AT = "19:00";

async function send(url: string, method: string, body: unknown) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Could not save.");
  return j;
}

/**
 * The first-run screen, one question at a time. Each step saves when it is left,
 * so closing the window half way loses nothing. See app/welcome/page.tsx.
 */
export function WelcomeFlow({
  home, profile, keys, hasCv, harvestAt,
}: {
  home: Home;
  profile: Profile;
  keys: SourceKeyStatus;
  hasCv: boolean;
  harvestAt: string | null;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Id>("start");
  const [name, setName] = useState(profile.name);
  const [headline, setHeadline] = useState(profile.headline);
  const [draft, setDraft] = useState<SearchDraft>(() => toDraft(home));
  const [keyStatus, setKeyStatus] = useState(keys);
  const [daily, setDaily] = useState(harvestAt !== null);
  const [cv, setCv] = useState<{ ok: boolean; text: string } | null>(hasCv ? { ok: true, text: "Your CV is in place." } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  const index = STEPS.findIndex((s) => s.id === step);
  const cover = coverageFor(draft.country);
  const problem = step === "work" ? draftProblem(draft) : null;
  const change = (patch: Partial<SearchDraft>) => setDraft((d) => ({ ...d, ...patch }));

  // Start on the country the browser is set to, unless one has been saved.
  useEffect(() => {
    if (home.saved) return;
    const region = navigator.languages.map((l) => new Intl.Locale(l).region).find((r) => r && isCountryCode(r));
    if (region) setDraft((d) => (d.country === region ? d : { ...toDraft({ ...home, country: region }) }));
  }, [home]);

  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus();
  }, [step]);

  async function run(work: () => Promise<unknown>, next?: Id) {
    setBusy(true);
    setError(null);
    try {
      await work();
      if (next) setStep(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const back = () => {
    setError(null);
    setStep(STEPS[index - 1].id);
  };
  const leave = (to: string) =>
    run(async () => {
      await send("/api/settings/setup", "PUT", { welcomed: true });
      router.push(to);
      router.refresh();
    });

  /** Save this step's answer, then go on. */
  function next() {
    const to = STEPS[index + 1].id;
    if (step === "you") return run(() => send("/api/settings/profile", "PUT", { name, headline }), to);
    if (step === "where" || step === "work") return run(async () => setDraft(toDraft((await saveSearch(draft)).home)), to);
    if (step === "keys") {
      // Only when the answer changed, so a time set elsewhere is not overwritten.
      if (daily === (harvestAt !== null)) return setStep(to);
      return run(() => send("/api/harvest", "PUT", { inApp: daily ? DAILY_AT : null }), to);
    }
    setStep(to);
  }

  async function upload(file: File) {
    await run(async () => {
      const body = new FormData();
      body.append("file", file);
      const r = await fetch("/api/settings/setup/cv", { method: "POST", body });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "The upload failed.");
      setCv(
        j.template
          ? { ok: true, text: `${j.name} is now your CV template. Tailored CVs keep its fonts and layout.` }
          : { ok: false, text: `Read ${j.name}, but tailored CVs need a Word .docx. Add that when you have it.` },
      );
    });
  }

  const titles = titlesOf(draft.it).length + titlesOf(draft.other).length;

  return (
    <div className="mx-auto max-w-2xl py-4 sm:py-10">
      {step === "start" ? (
        <LogoWithName size={240} className="mb-8" />
      ) : (
        <div className="mb-8 flex items-center justify-between gap-4">
          <span className="flex items-center gap-2.5 font-semibold tracking-tight text-fg">
            <Logo size={44} />
            Waypoint
          </span>
          {step !== "done" && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void leave("/")}>
              Skip setup
            </Button>
          )}
        </div>
      )}

      {step !== "start" && (
        <div className="mb-6 flex gap-1.5" role="img" aria-label={`Step ${index} of ${STEPS.length - 1}`}>
          {STEPS.slice(1).map((s, i) => (
            <span key={s.id} className={cn("h-1 flex-1 rounded-full", i < index ? "bg-accent" : "bg-surface-3")} />
          ))}
        </div>
      )}

      <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-fg outline-none">
        {STEPS[index].title}
      </h1>

      <form
        className="mt-2 space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && !problem) void next();
        }}
      >
        {step === "start" && (
          <>
            <p className="text-base text-fg-muted">
              Every job, application, CV and conversation of your job search, in one place on your own computer. A few
              questions first - about three minutes, and you can change every answer later.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" variant="primary" size="lg">
                Get started <ArrowRight size={15} aria-hidden />
              </Button>
              <Button variant="ghost" size="lg" disabled={busy} onClick={() => void leave("/")}>
                Skip setup
              </Button>
            </div>
            <div className="border-t border-line pt-4">
              <p className="text-sm text-fg-subtle">Used Waypoint before? Bring your jobs and settings with you.</p>
              <a href="/settings/backup" className={buttonClass("secondary", "md", "mt-2")}>
                <ArchiveRestore size={14} aria-hidden /> Restore a backup
              </a>
            </div>
          </>
        )}

        {step === "you" && (
          <>
            <p className="text-sm text-fg-subtle">Your name goes on the files the app saves, such as Jane_Smith_CV_Acme.docx.</p>
            <label className="block">
              <span className="mb-1 block text-sm text-fg">Your name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Jane Smith" autoComplete="name" className={INPUT} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-fg">One line about you (optional)</span>
              <input value={headline} onChange={(e) => setHeadline(e.target.value)} maxLength={160} placeholder="e.g. Junior software developer" className={INPUT} />
            </label>
          </>
        )}

        {step === "where" && <WhereFields draft={draft} onChange={change} />}
        {step === "work" && <WorkFields draft={draft} onChange={change} />}

        {step === "keys" && (
          <>
            <p className="text-sm text-fg-subtle">
              Once a day the app can search the free job boards for you.{" "}
              {cover.automatic
                ? `${draft.country === "GB" ? "Adzuna and Reed each ask" : "Adzuna asks"} for a free key, so that everyone has their own allowance. You can add it later under Settings, Sources.`
                : cover.text}
            </p>
            {titles === 0 && <Note ok={false}>You added no job titles, so there is nothing to search for yet. Go back to add some.</Note>}
            {titles > 0 && (
              <label className="flex cursor-pointer items-start gap-2.5">
                <input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]" />
                <span>
                  <span className="block text-sm text-fg">Search every day at {harvestAt ?? DAILY_AT}</span>
                  <span className="block text-2xs leading-relaxed text-fg-subtle">
                    While the app is open. If it was closed then, it searches when you next open it.
                  </span>
                </span>
              </label>
            )}
          </>
        )}

        {step === "cv" && (
          <>
            <p className="text-sm text-fg-subtle">
              Upload the CV you send today as a Word .docx. When the app tailors a CV for a job it edits the text inside
              your own file, so it keeps your look. Optional - you can do it later.
            </p>
            <input
              type="file"
              id="welcome-cv"
              accept=".docx,.pdf"
              className="peer sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void upload(f);
              }}
            />
            <label
              htmlFor="welcome-cv"
              className={buttonClass("secondary", "lg", cn("peer-focus-visible:ring-2 peer-focus-visible:ring-accent", busy ? "pointer-events-none opacity-50" : "cursor-pointer"))}
            >
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FileUp size={14} aria-hidden />}
              {cv?.ok ? "Choose a different CV" : "Choose your CV"}
            </label>
            {cv && <Note ok={cv.ok}>{cv.text}</Note>}
          </>
        )}

        {step === "done" && (
          <>
            <ul className="space-y-2 text-sm text-fg-muted">
              {[
                `Your board is set up for ${countryText(draft.country)}${draft.area ? `, with ${draft.area} first` : ""}.`,
                "Add a job yourself with Add job manually - paste its link and the app reads the advert.",
                "What the daily search finds goes to Collected adverts, a button on your board. Add the ones you like. A connected agent (Settings, Agents) can also read, score and add them for you.",
                "To score one job, tailor a CV or write a letter inside the app, finish Setup: your CV evidence, what you can apply for, and an AI model.",
              ].map((t) => (
                <li key={t} className="flex items-start gap-2">
                  <Check size={15} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" size="lg" disabled={busy} onClick={() => void leave("/")}>
                Open my board <ArrowRight size={15} aria-hidden />
              </Button>
              <Button size="lg" disabled={busy} onClick={() => void leave("/settings/setup")}>
                Finish Setup
              </Button>
            </div>
          </>
        )}

        {error && <Note ok={false}>{error}</Note>}
        {problem && <Note ok={false}>{problem}</Note>}

        {step !== "start" && step !== "done" && step !== "keys" && (
          <Buttons onBack={back} busy={busy} disabled={!!problem} />
        )}
        {step === "done" && (
          <Button variant="ghost" onClick={back} disabled={busy}>
            <ArrowLeft size={14} aria-hidden /> Back
          </Button>
        )}
      </form>

      {/* The key form saves by itself, and a form cannot sit inside a form. */}
      {step === "keys" && (
        <div className="mt-6 space-y-6">
          {cover.automatic && <SourceKeysForm initial={keyStatus} country={draft.country} onSaved={setKeyStatus} />}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void next();
            }}
          >
            <Buttons onBack={back} busy={busy} disabled={false} />
          </form>
        </div>
      )}
    </div>
  );
}

function Buttons({ onBack, busy, disabled }: { onBack: () => void; busy: boolean; disabled: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
      <Button variant="ghost" size="lg" onClick={onBack} disabled={busy}>
        <ArrowLeft size={14} aria-hidden /> Back
      </Button>
      <Button type="submit" variant="primary" size="lg" disabled={busy || disabled}>
        {busy && <Loader2 size={14} className="animate-spin" aria-hidden />} Next <ArrowRight size={14} aria-hidden />
      </Button>
    </div>
  );
}
