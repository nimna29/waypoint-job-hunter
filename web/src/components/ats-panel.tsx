"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ScanLine, RefreshCw, AlertTriangle, Info, CircleAlert, Check } from "lucide-react";
import { Panel, Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { AtsReport } from "@/lib/ats/score";

export type AtsScoreRow = {
  id: string;
  filename: string;
  score: number;
  band: string;
  updatedAt: string;
  report: AtsReport;
};

function bandStyle(score: number) {
  if (score >= 85) return { chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25", bar: "bg-emerald-400" };
  if (score >= 75) return { chip: "bg-green-500/15 text-green-300 ring-green-400/25", bar: "bg-green-400" };
  if (score >= 65) return { chip: "bg-amber-500/15 text-amber-300 ring-amber-400/25", bar: "bg-amber-400" };
  if (score >= 50) return { chip: "bg-orange-500/15 text-orange-300 ring-orange-400/25", bar: "bg-orange-400" };
  return { chip: "bg-red-500/15 text-red-300 ring-red-400/25", bar: "bg-red-400" };
}

const isMust = (zone: string) => zone === "essential" || zone === "responsibility";

export function AtsPanel({ jobId, scores }: { jobId: string; scores: AtsScoreRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  async function recheck() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}/ats`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "Could not run the ATS check");
      else router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not run the ATS check");
    } finally {
      setBusy(false);
    }
  }

  const primary = scores[0];

  return (
    <Panel
      title="ATS check"
      icon={<ScanLine size={13} aria-hidden />}
      action={
        <Button size="sm" onClick={recheck} disabled={busy}>
          <RefreshCw size={11} className={cn(busy && "animate-spin")} aria-hidden />
          {busy ? "Checking" : "Re-check"}
        </Button>
      }
    >
      <p className="text-xs leading-relaxed text-fg-subtle">
        A keyword-and-parse simulation of the screening software, not an opinion. Most
        recruiters filter at 70-75%, so anything below that is unlikely to be read by a person.
      </p>

      {error && (
        <p role="alert" className="mt-3 rounded-control bg-red-500/10 px-2.5 py-2 text-xs text-red-300 ring-1 ring-inset ring-red-400/20">
          {error}
        </p>
      )}

      {!primary && !error && (
        <p className="mt-3 text-xs text-fg-subtle">
          No CV scored yet. Build one with <code className="text-fg-subtle">cv:build</code>, or press
          Re-check once a tailored CV is attached.
        </p>
      )}

      {primary && <Report row={primary} showAll={showAll} onToggle={() => setShowAll((v) => !v)} />}

      {scores.length > 1 && (
        <div className="mt-4 border-t border-line pt-3">
          <p className="text-2xs uppercase tracking-wide text-fg-subtle">Other versions</p>
          <ul className="mt-1.5 space-y-1">
            {scores.slice(1).map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-fg-subtle">{s.filename}</span>
                <span
                  className={cn(
                    "shrink-0 rounded px-1.5 py-0.5 text-2xs font-semibold tabular-nums ring-1 ring-inset",
                    bandStyle(s.score).chip,
                  )}
                >
                  {s.score.toFixed(0)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function Report({
  row,
  showAll,
  onToggle,
}: {
  row: AtsScoreRow;
  showAll: boolean;
  onToggle: () => void;
}) {
  const r = row.report;
  const style = bandStyle(row.score);

  const missingMust = r.missing.filter((m) => isMust(m.zone));
  const missingNice = r.missing.filter((m) => !isMust(m.zone));

  return (
    <div className="mt-3.5 space-y-4">
      {/* score */}
      <div className="flex items-center gap-3">
        <div
          className={cn(
            "flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl ring-1 ring-inset tabular-nums",
            style.chip,
          )}
        >
          <span className="text-[19px] font-bold leading-none">{row.score.toFixed(0)}</span>
          <span className="text-2xs opacity-60">/ 100</span>
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-fg">{row.band}</p>
          <p className="text-xs leading-snug text-fg-subtle">{r.verdict}</p>
        </div>
      </div>

      {/* components */}
      <div className="space-y-1.5">
        {r.components.map((c) => {
          const pct = c.max ? (c.score / c.max) * 100 : 0;
          return (
            <div key={c.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5">
              <div className="flex items-center gap-2">
                <span className="truncate text-xs text-fg-muted">{c.label}</span>
              </div>
              <span className="text-2xs tabular-nums text-fg-subtle">
                {c.score} <span className="text-fg-faint">/ {c.max}</span>
              </span>
              <div className="col-span-2 h-1 overflow-hidden rounded-full bg-white/5">
                <div
                  className={cn("h-full rounded-full", bandStyle(pct).bar)}
                  style={{ width: `${Math.max(2, pct)}%` }}
                />
              </div>
              <p className="col-span-2 text-2xs leading-snug text-fg-subtle">{c.detail}</p>
            </div>
          );
        })}
      </div>

      {/* missing required */}
      {missingMust.length > 0 && (
        <div>
          <h4 className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-red-400">
            <CircleAlert size={11} /> Missing - the advert calls these required
          </h4>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {missingMust.slice(0, showAll ? 999 : 14).map((m) => (
              <span
                key={m.term}
                title={`${m.zone}, said ${m.count}x in the advert`}
                className="rounded px-1.5 py-0.5 text-2xs bg-red-500/10 text-red-300 ring-1 ring-inset ring-red-400/20"
              >
                {m.term}
              </span>
            ))}
          </div>
          {missingMust.length > 14 && (
            <button
              onClick={onToggle}
              className="mt-1.5 text-2xs text-fg-subtle underline-offset-2 hover:text-fg-muted hover:underline"
            >
              {showAll ? "Show fewer" : `Show all ${missingMust.length}`}
            </button>
          )}
        </div>
      )}

      {/* thin */}
      {r.weak.length > 0 && (
        <div>
          <h4 className="text-2xs font-medium uppercase tracking-wide text-amber-400">
            Thin - present but easy to miss
          </h4>
          <ul className="mt-1.5 space-y-1">
            {r.weak.slice(0, 6).map((w) => (
              <li key={w.term} className="flex gap-1.5 text-xs leading-snug text-fg-subtle">
                <span className="text-amber-500/60">•</span>
                <span>
                  <span className="text-fg-muted">{w.term}</span>{" "}
                  <span className="text-fg-subtle">
                    - only in a keyword list, no sentence backs it up
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* missing desirables */}
      {missingNice.length > 0 && (
        <div>
          <h4 className="text-2xs font-medium uppercase tracking-wide text-fg-subtle">
            Missing desirables
          </h4>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {missingNice.map((m) => (
              <span
                key={m.term}
                className="rounded px-1.5 py-0.5 text-2xs bg-white/5 text-fg-subtle ring-1 ring-inset ring-white/10"
              >
                {m.term}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* issues */}
      {r.issues.length > 0 && (
        <div>
          <h4 className="text-2xs font-medium uppercase tracking-wide text-fg-subtle">
            Document issues
          </h4>
          <ul className="mt-1.5 space-y-2">
            {r.issues.map((i, n) => {
              const Icon =
                i.severity === "critical" ? AlertTriangle : i.severity === "warning" ? CircleAlert : Info;
              const colour =
                i.severity === "critical"
                  ? "text-red-400"
                  : i.severity === "warning"
                    ? "text-amber-400"
                    : "text-fg-subtle";
              return (
                <li key={n} className="flex gap-1.5">
                  <Icon size={11} className={cn("mt-0.5 shrink-0", colour)} />
                  <div className="min-w-0">
                    <p className="text-xs leading-snug text-fg-muted">{i.message}</p>
                    <p className="text-2xs leading-snug text-fg-subtle">{i.fix}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {r.issues.length === 0 && missingMust.length === 0 && (
        <p className="flex items-center gap-1.5 text-xs text-emerald-300">
          <Check size={12} /> Nothing to fix - every required term is present and the file parses
          cleanly.
        </p>
      )}

      <p className="border-t border-line pt-2 text-2xs text-fg-faint">
        {row.filename} · {r.stats.cvWords} words read · {r.stats.mustHavesMatched}/
        {r.stats.mustHaves} required terms matched · title similarity {r.stats.titleMatch}%
      </p>
    </div>
  );
}
