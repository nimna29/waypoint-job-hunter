"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, FileText, FolderOpen, Loader2, RotateCcw, Save } from "lucide-react";
import { Button, Chip, Panel } from "@/components/ui";
import type { PathsReport } from "@/lib/paths-report";
import { PathPicker } from "./path-picker";

type Field = "backupDir" | "cvTemplate";

const FROM: Record<string, string> = {
  settings: "Chosen here",
  env: "From web/.env",
  default: "Default",
};

/**
 * The two paths a user chooses - the backup folder and the Word template -
 * and every other folder the app uses, shown so nothing is a mystery.
 *
 * Each can be pasted (Explorer's "Copy as path" works; the quotes are
 * stripped) or picked with Browse... - the system's picker in the desktop app,
 * the app's own folder browser in a browser (path-picker.tsx). A picked path is
 * saved straight away, through the same checks as a typed one.
 */
/** The paths as last saved, and the checked save that updates them. */
function usePaths(initial: PathsReport) {
  const router = useRouter();
  const [data, setData] = useState(initial);

  async function save(field: Field, value: string | null) {
    const r = await fetch("/api/settings/paths", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: value }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? "Could not save.");
    setData(j);
    router.refresh();
  }

  return [data, save] as const;
}

function BackupFolder({ info, onSave }: { info: PathsReport["backupDir"]; onSave: (field: Field, value: string | null) => Promise<void> }) {
  return (
    <PathSetting
      field="backupDir"
      title="Backup folder"
      icon={<FolderOpen size={13} className="text-accent" aria-hidden />}
      blurb="Where Back up DB writes its files, and where the safety copy goes before an import. A folder that Google Drive, OneDrive or Dropbox syncs puts a copy off this computer."
      note="Backups already taken stay where they are - move them yourself if you want them in the new folder."
      info={info}
      pickTitle="Choose the backup folder"
      placeholder="e.g. D:\Backups\Waypoint"
      onSave={onSave}
    />
  );
}

/** The backup folder on its own - for Settings > Setup. */
export function BackupFolderSetting({ initial }: { initial: PathsReport }) {
  const [data, save] = usePaths(initial);
  return <BackupFolder info={data.backupDir} onSave={save} />;
}

export function StoragePaths({ initial }: { initial: PathsReport }) {
  const [data, save] = usePaths(initial);

  return (
    <div className="space-y-4">
      <BackupFolder info={data.backupDir} onSave={save} />
      <PathSetting
        field="cvTemplate"
        title="CV template (Word)"
        icon={<FileText size={13} className="text-accent" aria-hidden />}
        blurb="Your CV as a .docx. Tailored CVs are edited inside it and cover letters borrow its fonts, margins and footer, so everything you send matches."
        info={data.cvTemplate}
        pickTitle="Choose your CV template"
        placeholder="e.g. C:\Users\you\Documents\My CV.docx"
        onSave={save}
      />

      <Panel title="Other folders" icon={<FolderOpen size={13} className="text-fg-subtle" aria-hidden />} bodyClassName="p-0">
        <table className="w-full text-sm">
          <tbody>
            {(
              [
                ["Data folder", data.fixed.dataRoot, "Profile, applications, research and practice files"],
                ["Uploaded job files", data.fixed.uploads, "A copy - the files themselves are in the database"],
                ["Job source results", data.fixed.sources, "What each search and the daily harvest found"],
                ["App", data.fixed.appDir, "The program itself"],
                ["These settings", data.fixed.configFile, "Kept on this computer only - never in a backup"],
              ] as const
            ).map(([label, value, hint]) => (
              <tr key={label} className="border-b border-line align-top last:border-0">
                <td className="w-44 px-4 py-2 text-fg-muted">{label}</td>
                <td className="px-4 py-2">
                  <code className="break-all text-xs text-fg">{value}</code>
                  <div className="text-2xs text-fg-subtle">{hint}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function PathSetting({
  field,
  title,
  icon,
  blurb,
  note,
  info,
  pickTitle,
  placeholder,
  onSave,
}: {
  field: Field;
  title: string;
  icon: React.ReactNode;
  blurb: string;
  note?: string;
  info: { path: string; from: string; default: string; exists: boolean };
  pickTitle: string;
  placeholder: string;
  onSave: (field: Field, value: string | null) => Promise<void>;
}) {
  const [value, setValue] = useState(info.from === "settings" ? info.path : "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = value.trim() !== (info.from === "settings" ? info.path : "");

  async function run(v: string | null) {
    setBusy(true);
    setMsg(null);
    try {
      await onSave(field, v);
      setMsg({ ok: true, text: v ? "Checked and saved." : "Back to the default." });
      if (!v) setValue("");
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title={title} icon={icon}>
      <p className="text-sm text-fg-muted">{blurb}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-fg-subtle">In use:</span>
        <code className="min-w-0 break-all text-fg">{info.path}</code>
        <Chip>{FROM[info.from] ?? info.from}</Chip>
        {!info.exists && (
          <span className="flex items-center gap-1 text-amber-300">
            <CircleAlert size={12} aria-hidden />
            {field === "backupDir" ? "not created yet - it will be on the first backup" : "no file there yet"}
          </span>
        )}
      </div>

      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && value.trim()) run(value);
        }}
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          spellCheck={false}
          aria-label={title}
          className="h-8 min-w-0 flex-1 rounded-control border border-line bg-surface-2 px-2.5 font-mono text-xs text-fg placeholder:text-fg-faint focus:border-accent/60 focus:outline-none"
        />
        <Button type="submit" variant="primary" disabled={busy || !dirty || !value.trim()}>
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />} Save
        </Button>
        <PathPicker
          kind={field === "backupDir" ? "folder" : "docx"}
          title={pickTitle}
          current={info.path}
          disabled={busy}
          onPick={(p) => {
            setValue(p);
            run(p);
          }}
        />
        {info.from === "settings" && (
          <Button variant="ghost" disabled={busy} onClick={() => run(null)} title={`Default: ${info.default}`}>
            <RotateCcw size={14} aria-hidden /> Use default
          </Button>
        )}
      </form>

      {msg && (
        <p className={`mt-2 flex items-start gap-1.5 text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>
          {msg.ok ? <CircleCheck size={13} className="mt-px shrink-0" aria-hidden /> : <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />}
          {msg.text}
        </p>
      )}
      <p className="mt-2 text-2xs text-fg-subtle">
        Press <span className="text-fg-muted">Browse...</span> to pick it, or paste a full path - Explorer&apos;s{" "}
        <span className="text-fg-muted">Copy as path</span> works.
        {note ? ` ${note}` : ""}
      </p>
    </Panel>
  );
}
