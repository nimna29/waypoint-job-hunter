"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Download, FileUp, Loader2, ShieldAlert, ShieldCheck, Upload, X } from "lucide-react";
import { Button, Panel } from "@/components/ui";
import { cn, formatDateTime } from "@/lib/utils";

/** The tables a reader recognises, by the name the app uses for them. Others show as-is. */
const LABEL: Record<string, string> = {
  Job: "Jobs",
  Attachment: "Uploaded files",
  Document: "CVs and letters on jobs",
  Activity: "Job activity log",
  AtsScore: "ATS scores",
  Contact: "Network contacts",
  Research: "Research dossiers",
  Certification: "Certifications",
  PracticeDeck: "Practice decks",
  PracticeCard: "Practice cards",
  PracticeProgress: "Practice progress",
  ChatThread: "AI chats",
  ChatMessage: "AI chat messages",
  LlmProvider: "AI connections",
  Doc: "Vault files",
  DocRevision: "Vault file versions",
  HarvestAdvert: "Harvest archive adverts",
};

type Inspection = {
  manifest: { appVersion: string; createdAt: string; host: string; tables: string[] };
  counts: Record<string, number>;
  unknownTables: string[];
  droppedFields: { table: string; field: string }[];
  missingRequired: { table: string; field: string }[];
  untouchedTables: string[];
};
type Preview = { token: string; bytes: number; inspection: Inspection; current: Record<string, number> };
type DownloadState = { kind: "idle" } | { kind: "syncing" } | { kind: "started" } | { kind: "warn"; text: string; conflicts: string[] };
type Step =
  | { kind: "idle" }
  | { kind: "checking"; name: string }
  | { kind: "preview"; name: string; preview: Preview }
  | { kind: "importing"; name: string; preview: Preview; line: string; table?: { name: string; done: number; total: number }; safety?: string }
  | {
      kind: "done";
      counts: Record<string, number>;
      safety?: string;
      files?: { ok: boolean; vault: string; uploads: string };
    }
  | { kind: "error"; error: string };

const fmtBytes = (n: number) =>
  n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const fmtN = (n: number) => n.toLocaleString("en-GB");

export function BackupTransfer({
  version,
  harvestRows,
  totalRows,
  dbSize,
  backupDir,
}: {
  version: string;
  harvestRows: number;
  totalRows: number;
  dbSize: string | null;
  backupDir: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [harvest, setHarvest] = useState(true);
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [agreed, setAgreed] = useState(false);
  const [dl, setDl] = useState<DownloadState>({ kind: "idle" });
  const exportUrl = `/api/backup/export${harvest ? "?harvest=1" : ""}`;

  /*
   * Files first, then the download (2026-11-22). The download reads the
   * database only, so a CV or profile file changed on disk since the last
   * Back up DB would be missing from it - /api/backup/sync puts them in.
   */
  async function download(force = false) {
    if (!force) {
      setDl({ kind: "syncing" });
      try {
        const r = await fetch("/api/backup/sync", { method: "POST" });
        const j = await r.json();
        if (!r.ok || !j.ok || j.conflicts?.length) {
          setDl({
            kind: "warn",
            conflicts: j.conflicts ?? [],
            text: j.conflicts?.length
              ? "These files changed both on disk and in the database, so the backup would hold the database copy:"
              : `Your files could not all be saved into the database first (${[j.uploads?.summary, j.vault?.summary].filter(Boolean).join("; ") || "no details"}). The backup would hold what the database has.`,
          });
          return;
        }
      } catch {
        setDl({ kind: "warn", conflicts: [], text: "Your files could not be saved into the database first. The backup would hold what the database has." });
        return;
      }
    }
    // A plain navigation to an attachment downloads it and stays on this page.
    window.location.assign(exportUrl);
    setDl({ kind: "started" });
  }

  async function choose(file: File) {
    setAgreed(false);
    setStep({ kind: "checking", name: file.name });
    try {
      const r = await fetch("/api/backup/import", { method: "POST", body: file });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "The file could not be read.");
      setStep({ kind: "preview", name: file.name, preview: j });
    } catch (e) {
      setStep({ kind: "error", error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  async function cancel(preview: Preview) {
    setStep({ kind: "idle" });
    await fetch(`/api/backup/import?token=${preview.token}`, { method: "DELETE" }).catch(() => {});
  }

  async function apply(name: string, preview: Preview) {
    let state: Extract<Step, { kind: "importing" }> = { kind: "importing", name, preview, line: "Starting…" };
    setStep(state);
    const update = (s: Partial<typeof state>) => setStep((state = { ...state, ...s }));
    try {
      const r = await fetch("/api/backup/import/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: preview.token, confirm: "REPLACE" }),
      });
      if (!r.ok || !r.body) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error ?? "The import could not start.");
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const msg = JSON.parse(buf.slice(0, nl));
          buf = buf.slice(nl + 1);
          if (msg.phase === "safety") update({ line: "Saving a safety copy of your current data first…" });
          else if (msg.phase === "safety-done") update({ line: "Safety copy saved. Importing…", safety: msg.file });
          else if (msg.phase === "table")
            update({ line: `Importing ${LABEL[msg.table] ?? msg.table}`, table: { name: msg.table, done: msg.done, total: msg.total } });
          else if (msg.phase === "files") update({ line: "Imported. Writing your files back to the data folder…", table: undefined });
          else if (msg.phase === "done") {
            finished = true;
            setStep({ kind: "done", counts: msg.counts, safety: state.safety, files: msg.files });
            router.refresh();
          } else if (msg.phase === "error") throw new Error(msg.error);
        }
      }
      if (!finished) throw new Error("The connection closed before the import finished. Nothing was changed.");
    } catch (e) {
      setStep({ kind: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  const busy = step.kind === "checking" || step.kind === "importing";

  return (
    <div className="space-y-4">
      <Panel title="Download a backup" icon={<Download size={13} className="text-accent" aria-hidden />}>
        <p className="text-sm text-fg-muted">
          Everything in the app as one file: jobs, notes, uploaded PDFs, CVs and letters, the network,
          research, practice progress, chats and every vault file with its versions. It opens in this
          version of the app or any later one, on any computer.
        </p>
        <p className="mt-1.5 text-xs text-fg-subtle">
          {fmtN(totalRows)} rows{dbSize ? ` · ${dbSize} in the database` : ""} · app version {version}
        </p>
        <label className="mt-3 flex items-start gap-2 text-sm text-fg-muted">
          <input
            type="checkbox"
            className="mt-0.5 accent-[var(--color-accent)]"
            checked={harvest}
            onChange={(e) => setHarvest(e.target.checked)}
          />
          <span>
            Include the harvest archive{" "}
            <span className="text-fg-subtle">
              ({fmtN(harvestRows)} adverts kept for research - most of the file size; the board does not need them)
            </span>
          </span>
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={dl.kind === "syncing"} onClick={() => download()}>
            {dl.kind === "syncing" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Download size={14} aria-hidden />}
            {dl.kind === "syncing" ? "Saving your files into it first..." : "Download backup"}
          </Button>
          {dl.kind === "started" && (
            <span className="flex items-center gap-1.5 text-xs text-emerald-300">
              <CircleCheck size={13} aria-hidden /> Your files are in it - the download has started.
            </span>
          )}
        </div>
        {dl.kind === "warn" && (
          <div className="mt-3 rounded-control border border-amber-400/30 bg-amber-400/5 p-3 text-xs text-amber-200">
            <p className="flex items-start gap-1.5">
              <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />
              <span>{dl.text}</span>
            </p>
            {dl.conflicts.length > 0 && (
              <ul className="ml-5 mt-1 list-disc font-mono text-2xs text-amber-100/80">
                {dl.conflicts.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => download(true)}>
                <Download size={12} aria-hidden /> Download anyway
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDl({ kind: "idle" })}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Import a backup" icon={<Upload size={13} className="text-accent" aria-hidden />}>
        <p className="text-sm text-fg-muted">
          Load a <code className="text-fg">.jhbackup</code> file made by this app. It{" "}
          <strong className="font-medium text-fg">replaces</strong> what is here now, table for table.
          The file is checked first and nothing changes until you confirm.
        </p>
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-fg-subtle">
          <ShieldCheck size={13} className="mt-px shrink-0 text-emerald-400" aria-hidden />
          <span>
            A safety copy of your current data is saved to <code className="text-fg-muted">{backupDir}</code>{" "}
            before anything is replaced.
          </span>
        </p>
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-fg-subtle">
          <ShieldAlert size={13} className="mt-px shrink-0 text-amber-400" aria-hidden />
          <span>
            Only import a backup you made yourself. It brings its own files with it - CVs, notes, settings - and
            writes them into your data folder, so a file from someone else is trusted as much as your own.
          </span>
        </p>

        <input
          ref={input}
          type="file"
          accept=".jhbackup,application/gzip,application/octet-stream"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && choose(e.target.files[0])}
        />

        {(step.kind === "idle" || step.kind === "done" || step.kind === "error") && (
          <div className="mt-3 space-y-3">
            {step.kind === "error" && (
              <div className="flex items-start gap-2 rounded-control border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">
                <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
                <span className="min-w-0 whitespace-pre-wrap break-words">
                  {step.error}
                  <span className="mt-1 block text-xs text-red-200/70">Your data has not been changed.</span>
                </span>
              </div>
            )}
            {step.kind === "done" && (
              <div className="flex items-start gap-2 rounded-control border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
                <CircleCheck size={15} className="mt-0.5 shrink-0" aria-hidden />
                <span className="min-w-0">
                  Imported {fmtN(Object.values(step.counts).reduce((a, b) => a + b, 0))} rows across{" "}
                  {Object.keys(step.counts).length} tables.
                  {step.safety && (
                    <span className="mt-1 block break-all text-xs text-emerald-200/70">
                      Your previous data is in {step.safety}
                    </span>
                  )}
                  {step.files && (
                    <span className="mt-1 block text-xs text-emerald-200/70">
                      {step.files.ok
                        ? "Your files were written back to the data folder."
                        : "Some files could not be written back to the data folder - the data itself is imported. Details are in the server log."}
                    </span>
                  )}
                </span>
              </div>
            )}
            <Button variant="secondary" onClick={() => input.current?.click()}>
              <FileUp size={14} aria-hidden /> Choose a backup file…
            </Button>
          </div>
        )}

        {step.kind === "checking" && (
          <p className="mt-3 flex items-center gap-2 text-sm text-fg-muted">
            <Loader2 size={14} className="animate-spin text-accent" aria-hidden />
            Uploading and checking {step.name}…
          </p>
        )}

        {(step.kind === "preview" || step.kind === "importing") && (
          <ImportPreview
            name={step.name}
            preview={step.preview}
            busy={busy}
            agreed={agreed}
            setAgreed={setAgreed}
            onCancel={() => cancel(step.preview)}
            onApply={() => apply(step.name, step.preview)}
            progress={step.kind === "importing" ? step : null}
          />
        )}
      </Panel>
    </div>
  );
}

function ImportPreview({
  name,
  preview,
  busy,
  agreed,
  setAgreed,
  onCancel,
  onApply,
  progress,
}: {
  name: string;
  preview: Preview;
  busy: boolean;
  agreed: boolean;
  setAgreed: (v: boolean) => void;
  onCancel: () => void;
  onApply: () => void;
  progress: { line: string; table?: { name: string; done: number; total: number } } | null;
}) {
  const { inspection: ins, current, bytes } = preview;
  const blocked = ins.missingRequired.length > 0;
  // The tables worth showing: anything with rows on either side, named ones first.
  const rows = ins.manifest.tables
    .filter((t) => (ins.counts[t] ?? 0) > 0 || (current[t] ?? 0) > 0)
    .sort((a, b) => Number(!(a in LABEL)) - Number(!(b in LABEL)));

  return (
    <div className="mt-3 space-y-3">
      <div className="rounded-control border border-line bg-surface-2 p-3 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="min-w-0 break-all font-medium text-fg">{name}</span>
          <span className="text-xs text-fg-subtle">{fmtBytes(bytes)}</span>
        </div>
        <p className="mt-1 text-xs text-fg-subtle">
          Made {formatDateTime(ins.manifest.createdAt)} on {ins.manifest.host} by app version{" "}
          {ins.manifest.appVersion}. Checked end to end - complete and readable.
        </p>
      </div>

      <div className="overflow-x-auto rounded-control border border-line">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-2xs uppercase tracking-[0.06em] text-fg-subtle">
              <th className="px-3 py-2 font-semibold">What</th>
              <th className="px-3 py-2 text-right font-semibold">In the backup</th>
              <th className="px-3 py-2 text-right font-semibold">Here now</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const live = progress?.table?.name === t;
              return (
                <tr key={t} className={cn("border-b border-line last:border-0", live && "bg-accent/5")}>
                  <td className="px-3 py-1.5 text-fg-muted">{LABEL[t] ?? t}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-fg">{fmtN(ins.counts[t] ?? 0)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-fg-subtle">{fmtN(current[t] ?? 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(ins.untouchedTables.length > 0 || ins.unknownTables.length > 0 || ins.droppedFields.length > 0) && (
        <ul className="space-y-1 text-xs text-fg-subtle">
          {ins.untouchedTables.length > 0 && (
            <li>
              Not in this backup, so left as they are here:{" "}
              {ins.untouchedTables.map((t) => LABEL[t] ?? t).join(", ")}.
            </li>
          )}
          {ins.unknownTables.length > 0 && (
            <li>No longer used by this version, so skipped: {ins.unknownTables.join(", ")}.</li>
          )}
          {ins.droppedFields.length > 0 && (
            <li>
              Fields this version no longer has, so dropped:{" "}
              {ins.droppedFields.map((f) => `${f.table}.${f.field}`).join(", ")}.
            </li>
          )}
          {(ins.counts.LlmProvider ?? 0) > 0 && (
            <li>
              AI connection keys are encrypted with a secret that stays on the PC that made them. On a
              different computer, type the keys in again under AI models.
            </li>
          )}
        </ul>
      )}

      {blocked && (
        <p className="flex items-start gap-2 text-sm text-red-300">
          <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
          This backup is missing fields this version requires (
          {ins.missingRequired.map((f) => `${f.table}.${f.field}`).join(", ")}), so it cannot be imported.
        </p>
      )}

      {progress ? (
        <div className="space-y-1.5">
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <Loader2 size={14} className="animate-spin text-accent" aria-hidden />
            {progress.line}
            {progress.table && progress.table.total > 0 && (
              <span className="tabular-nums text-fg-subtle">
                {fmtN(progress.table.done)} / {fmtN(progress.table.total)}
              </span>
            )}
          </p>
          <p className="text-xs text-fg-subtle">Keep this tab open. If anything fails, nothing is changed.</p>
        </div>
      ) : (
        !blocked && (
          <div className="space-y-3">
            <label className="flex items-start gap-2 text-sm text-fg-muted">
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--color-accent)]"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              <span>
                Replace the data here with this backup. A safety copy of the current data is saved
                first.
              </span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" disabled={!agreed || busy} onClick={onApply}>
                <Upload size={14} aria-hidden /> Import and replace
              </Button>
              <Button variant="ghost" onClick={onCancel}>
                <X size={14} aria-hidden /> Cancel
              </Button>
            </div>
          </div>
        )
      )}
      {blocked && !progress && (
        <Button variant="ghost" onClick={onCancel}>
          <X size={14} aria-hidden /> Cancel
        </Button>
      )}
    </div>
  );
}
