"use client";

import { useEffect, useMemo, useState } from "react";
import { Archive, Loader2, Undo2 } from "lucide-react";
import type { JobTrack } from "@prisma/client";
import { KEEP_TEXT, TIDY_AGES, TIDY_FITS, tidyReasons, type KeepReason, type TidyJob, type TidyRules } from "@/lib/tidy";
import { cn, formatDateTime } from "@/lib/utils";
import { bulkJobs, countJobs, useBulkDone, type Notice } from "./job-selection";
import { Modal } from "./modal";
import { Button, FitScore } from "./ui";

/**
 * Tidy up - archive the New jobs that are old, a low match or closed, in one go
 * (2026-12-26). It lists exactly what will go, best match first, so a good job is the
 * first thing seen, and recounts in the browser as a rule changes. Rules: lib/tidy.ts.
 */
type Data = { jobs: TidyJob[]; last: { batch: string; at: string; count: number } | null };

const BOX = "h-4 w-4 shrink-0 accent-[var(--color-accent)]";
const SELECT =
  "h-8 rounded-control border border-line bg-surface-2 px-2 text-xs text-fg-muted outline-none transition hover:border-line-2 focus:border-accent/70";

export function TidyUpButton({ track }: { track: JobTrack }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Archive size={13} aria-hidden /> Tidy up
      </Button>
      {/* Mounted only while open, so it always starts from a fresh count. */}
      {open && <TidyUp track={track} onClose={() => setOpen(false)} />}
    </>
  );
}

function TidyUp({ track, onClose }: { track: JobTrack; onClose: () => void }) {
  const done = useBulkDone();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState({ age: true, fit: false, closed: false });
  const [days, setDays] = useState(30);
  const [below, setBelow] = useState(6);
  const [match, setMatch] = useState<TidyRules["match"]>("any");
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let live = true;
    fetch(`/api/jobs/bulk?track=${track}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((d: Data) => live && setData(d))
      .catch(() => live && setError("Could not read your jobs. Close this and try again."));
    return () => {
      live = false;
    };
  }, [track]);

  const found = useMemo(() => {
    const rules: TidyRules = { olderThan: on.age ? days : null, below: on.fit ? below : null, closed: on.closed, match };
    const list: { job: TidyJob; why: string }[] = [];
    const kept: Record<KeepReason, number> = { pinned: 0, next: 0, work: 0 };
    const each = { age: 0, fit: 0, closed: 0 };
    const alone = { olderThan: null, below: null, closed: false, match: "any" } as const;
    for (const job of data?.jobs ?? []) {
      const why = tidyReasons(job, rules);
      if (job.keep) {
        if (why.length) kept[job.keep]++;
        continue;
      }
      if (tidyReasons(job, { ...alone, olderThan: days }).length) each.age++;
      if (tidyReasons(job, { ...alone, below }).length) each.fit++;
      if (tidyReasons(job, { ...alone, closed: true }).length) each.closed++;
      if (why.length) list.push({ job, why: why.join(", ") });
    }
    return { list, each, kept };
  }, [data, on, days, below, match]);

  const going = found.list.filter((f) => !unticked.has(f.job.id));
  const strong = going.filter((f) => (f.job.fitScore ?? 0) >= 8).length;
  const kept = (Object.keys(KEEP_TEXT) as KeepReason[]).filter((k) => found.kept[k]).map((k) => `${found.kept[k]} ${KEEP_TEXT[k]}`);

  async function act(work: () => Promise<Notice>) {
    setBusy(true);
    setError(null);
    try {
      done(await work());
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Nothing was changed.");
      setBusy(false);
    }
  }
  const archive = () =>
    act(async () => {
      const r = await bulkJobs({ action: "status", status: "ARCHIVED", ids: going.map((f) => f.job.id), onlyNew: true });
      return { text: `Archived ${countJobs(r.count)}.`, undo: r.count ? { action: "restore", batch: r.batch } : undefined };
    });
  const putBack = (batch: string) =>
    act(async () => ({ text: `Put back ${countJobs((await bulkJobs({ action: "restore", batch })).count)}.` }));

  const rule = (key: keyof typeof on, text: React.ReactNode) => (
    <div className="flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1">
      <label className="flex cursor-pointer items-center gap-2.5 text-fg">
        <input type="checkbox" checked={on[key]} onChange={(e) => setOn({ ...on, [key]: e.target.checked })} className={BOX} />
        {text}
      </label>
      {key === "age" && (
        <select aria-label="How old" value={days} onChange={(e) => { setDays(Number(e.target.value)); setOn({ ...on, age: true }); }} className={SELECT}>
          {TIDY_AGES.map((a) => <option key={a.days} value={a.days}>{a.label}</option>)}
        </select>
      )}
      {key === "fit" && (
        <select aria-label="Match below" value={below} onChange={(e) => { setBelow(Number(e.target.value)); setOn({ ...on, fit: true }); }} className={SELECT}>
          {TIDY_FITS.map((f) => <option key={f} value={f}>{f.toFixed(1)}</option>)}
        </select>
      )}
      {data && <span className="ml-auto tabular-nums text-fg-faint">{countJobs(found.each[key])}</span>}
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      size="lg"
      title="Tidy up the board"
      subtitle="Archives New jobs in one go, whatever the filters show. Nothing is deleted, and you can put them back."
      icon={<Archive size={16} className="text-accent-soft" aria-hidden />}
      footer={
        <>
          <Button size="lg" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" size="lg" onClick={archive} disabled={busy || !going.length}>
            {busy ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Archive size={13} aria-hidden />}
            {going.length ? `Archive ${countJobs(going.length)}` : "Nothing to archive"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 px-5 py-4 text-xs leading-relaxed text-fg-muted">
        {data?.last && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line px-3 py-2">
            <span>
              Last time: {countJobs(data.last.count)} archived, {formatDateTime(data.last.at)}.
            </span>
            <Button size="sm" onClick={() => putBack(data.last!.batch)} disabled={busy}>
              <Undo2 size={12} aria-hidden /> Put them back
            </Button>
          </div>
        )}

        <fieldset className="space-y-1" disabled={busy}>
          <legend className="sr-only">Which jobs to archive</legend>
          {rule("age", "Older than")}
          {rule("fit", "Match below")}
          {rule("closed", "Closing date has passed")}
          {Object.values(on).filter(Boolean).length > 1 && (
            <div role="radiogroup" aria-label="How the rules combine" className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-2.5">
              {(["any", "all"] as const).map((m) => (
                <label key={m} className="flex cursor-pointer items-center gap-2">
                  <input type="radio" name="tidy-match" checked={match === m} onChange={() => setMatch(m)} className={BOX} />
                  {m === "any" ? "Any one of these is enough" : "All of these at once"}
                </label>
              ))}
            </div>
          )}
        </fieldset>

        {!data && !error && (
          <p className="flex items-center gap-2 text-fg-faint">
            <Loader2 size={13} className="animate-spin" aria-hidden /> Reading your jobs
          </p>
        )}
        {error && <p role="alert" className="rounded-control border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-red-300">{error}</p>}

        {data && found.list.length > 0 && (
          <div className="space-y-2">
            <p>
              Best match first. Untick any you want to keep.
              {strong > 0 && <span className="text-amber-300"> {strong} of these {strong === 1 ? "scores" : "score"} 8 or more.</span>}
            </p>
            <ul className="max-h-72 divide-y divide-line/60 overflow-y-auto rounded-control border border-line">
              {found.list.map(({ job, why }) => {
                const ticked = !unticked.has(job.id);
                return (
                  <li key={job.id}>
                    <label className={cn("flex cursor-pointer items-center gap-3 px-3 py-2 transition hover:bg-white/[0.035]", !ticked && "opacity-55")}>
                      <input
                        type="checkbox"
                        checked={ticked}
                        disabled={busy}
                        onChange={() => {
                          const next = new Set(unticked);
                          if (!next.delete(job.id)) next.add(job.id);
                          setUnticked(next);
                        }}
                        className={BOX}
                      />
                      <span className="w-14 shrink-0"><FitScore score={job.fitScore} size="sm" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-fg">{job.title}</span>
                        <span className="block truncate text-2xs text-fg-faint">{[job.company, why].filter(Boolean).join(" · ")}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {data && !found.list.length && <p className="text-fg-faint">No New jobs match.</p>}
        {kept.length > 0 && <p className="text-fg-faint">Kept on the board: {kept.join(", ")}.</p>}
      </div>
    </Modal>
  );
}
