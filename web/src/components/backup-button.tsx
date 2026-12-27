"use client";

import { useCallback, useEffect, useState } from "react";
import { DatabaseBackup, Loader2, Check, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconButton } from "./ui";

type Status = {
  count: number;
  latest: { file: string; at: string; bytes: number } | null;
  ageHours: number | null;
  stale: boolean;
  dir: string;
};

type Result = {
  ok: boolean;
  sync: { ok: boolean; output: string };
  /** `vault push` - every changed personal file stored as a revision. */
  vault?: { ok: boolean; output: string };
  /** `harvest:archive` - new adverts in, and the archive's own dump if it changed. */
  archive?: { ok: boolean; output: string };
  backup: { ok: boolean; output: string };
} & Status;

function age(hours: number | null) {
  if (hours == null) return "never";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m ago`;
  if (hours < 48) return `${Math.round(hours)}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/**
 * Take a database backup by hand.
 *
 * This is the ONLY thing that takes a backup. The daily scheduled task was
 * removed on 2026-08-26, so nothing runs unless they press
 * this. It turns amber once the newest backup is over 48 hours old - that
 * warning is now the only reminder there is, so it matters more, not less.
 */
export function BackupButton() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/backup", { cache: "no-store" });
      if (res.ok) setStatus(await res.json());
    } catch {
      /* the badge is a convenience; a failure here is not worth shouting about */
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run() {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/backup", { method: "POST" });
      const json: Result = await res.json();
      setResult(json);
      setStatus(json);
    } catch (e) {
      setResult({
        ok: false,
        sync: { ok: false, output: "" },
        backup: { ok: false, output: e instanceof Error ? e.message : "Request failed" },
        count: 0,
        latest: null,
        ageHours: null,
        stale: true,
        dir: "",
      });
    } finally {
      setBusy(false);
    }
  }

  const stale = status?.stale ?? false;

  return (
    <>
      <button
        onClick={run}
        disabled={busy}
        title={
          status?.latest
            ? `Newest backup: ${status.latest.file} (${age(status.ageHours)}), ${status.count} kept in ${status.dir}.\nSyncs attachments into the database first, so the dump is complete.`
            : `No backup found yet. Takes one now, into ${status?.dir ?? "the backup folder"}`
        }
        className={cn(
          "flex h-9 items-center gap-2 rounded-control border px-3 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60",
          stale
            ? "border-amber-500/50 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
            : "border-line bg-surface-2 text-fg-subtle hover:border-line-2 hover:text-fg",
        )}
      >
        {busy ? (
          <Loader2 size={12} className="animate-spin" />
        ) : stale ? (
          <TriangleAlert size={12} />
        ) : (
          <DatabaseBackup size={12} />
        )}
        {busy ? "Backing up…" : "Back up DB"}
        {status && (
          <span className={cn("text-2xs tabular-nums", stale ? "text-amber-200/85" : "text-fg-faint")}>
            {age(status.ageHours)}
          </span>
        )}
      </button>

      {result && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "fixed bottom-4 right-4 z-50 w-[min(560px,calc(100vw-2rem))] rounded-panel border p-3 shadow-2xl",
            result.ok
              ? "border-emerald-500/40 bg-surface"
              : "border-red-500/40 bg-surface",
          )}
        >
          <div className="flex items-center gap-2">
            {result.ok ? (
              <Check size={14} className="text-emerald-400" />
            ) : (
              <TriangleAlert size={14} className="text-red-400" />
            )}
            <span className="text-xs font-medium text-fg">
              {result.ok ? "Backup complete" : "Backup failed"}
            </span>
            {result.latest && (
              <span className="text-2xs text-fg-subtle">
                {result.latest.file} · {(result.latest.bytes / 1024 / 1024).toFixed(1)} MB
              </span>
            )}
            <IconButton label="Dismiss" size="sm" onClick={() => setResult(null)} className="ml-auto">
              <X size={13} />
            </IconButton>
          </div>
          <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-2 p-2.5 text-2xs leading-relaxed text-fg-subtle">
            {[result.sync.output, result.vault?.output, result.archive?.output, result.backup.output].filter(Boolean).join("\n\n")}
          </pre>
        </div>
      )}
    </>
  );
}
