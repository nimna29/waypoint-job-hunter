"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowUp, CircleAlert, FileText, Folder, FolderOpen, FolderSearch, HardDrive, Loader2 } from "lucide-react";
import { Button, IconButton } from "@/components/ui";
import { Modal } from "@/components/modal";
import { cn } from "@/lib/utils";

/**
 * The Browse... button beside a path setting - so a folder or the CV template
 * can be picked by clicking through folders, not only pasted. Added 2026-11-22.
 *
 * In the desktop app it opens the system's own picker (desktop/src/preload.cjs
 * puts `window.waypointDesktop` there). In a browser, which never hands a page
 * a real path, it opens a folder browser over GET /api/settings/browse. Either
 * way the chosen path goes to `onPick`, which saves it through the same checked
 * PUT as a typed path.
 */

type Kind = "folder" | "docx";

declare global {
  interface Window {
    waypointDesktop?: {
      pickPath: (opts: { kind: Kind; title?: string; defaultPath?: string }) => Promise<string | null>;
    };
  }
}

type Listing = {
  dir: string;
  parent: string | null;
  entries: { name: string; path: string; type: "dir" | "file" }[];
  truncated?: boolean;
  places?: { label: string; path: string }[];
};

export function PathPicker({
  kind,
  title,
  current,
  disabled,
  onPick,
}: {
  kind: Kind;
  /** The dialog's title, e.g. "Choose the backup folder". */
  title: string;
  /** Where to start: the path in use now. */
  current: string;
  disabled?: boolean;
  onPick: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);

  async function browse() {
    const desktop = typeof window !== "undefined" ? window.waypointDesktop : undefined;
    if (desktop) {
      const p = await desktop.pickPath({ kind, title, defaultPath: current }).catch(() => null);
      if (p) onPick(p);
      return;
    }
    setOpen(true);
  }

  return (
    <>
      <Button onClick={browse} disabled={disabled}>
        <FolderSearch size={14} aria-hidden /> Browse...
      </Button>
      {open && (
        <FolderBrowser
          kind={kind}
          title={title}
          start={current}
          onClose={() => setOpen(false)}
          onPick={(p) => {
            setOpen(false);
            onPick(p);
          }}
        />
      )}
    </>
  );
}

function FolderBrowser({
  kind,
  title,
  start,
  onClose,
  onPick,
}: {
  kind: Kind;
  title: string;
  start: string;
  onClose: () => void;
  onPick: (path: string) => void;
}) {
  const [list, setList] = useState<Listing | null>(null);
  const [places, setPlaces] = useState<Listing["places"]>([]);
  const [address, setAddress] = useState(start);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** A typed folder that does not exist yet - saving it creates it. */
  const [missing, setMissing] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);

  const load = useCallback(
    async (dir: string, opts: { exact?: boolean; places?: boolean } = {}) => {
      setLoading(true);
      setError(null);
      setMissing(null);
      setFile(null);
      const q = new URLSearchParams({ dir, kind });
      if (opts.exact) q.set("exact", "1");
      if (opts.places) q.set("places", "1");
      try {
        const r = await fetch(`/api/settings/browse?${q}`);
        const j = await r.json();
        if (j.places) setPlaces(j.places);
        if (!r.ok) {
          setError(j.error ?? "That folder cannot be opened.");
          if (kind === "folder" && j.code === "ENOENT" && j.dir) setMissing(j.dir);
          return;
        }
        setList(j);
        setAddress(j.dir);
      } catch {
        setError("The app did not answer.");
      } finally {
        setLoading(false);
      }
    },
    [kind],
  );

  useEffect(() => {
    load(start, { places: true });
  }, [load, start]);

  // After a failed open the list still shows the last folder, so only a
  // missing (to be created) folder can be chosen until another one opens.
  const chosen = kind === "folder" ? (error ? missing : (list?.dir ?? null)) : file;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={title}
      icon={<FolderOpen size={16} className="text-accent" aria-hidden />}
      subtitle={kind === "folder" ? "Open the folder you want, then choose it." : "Open the folder it is in, then pick the .docx."}
      footer={
        <>
          {chosen && (
            <code className="mr-auto min-w-0 truncate text-2xs text-fg-subtle" title={chosen}>
              {chosen}
            </code>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!chosen || loading} onClick={() => chosen && onPick(chosen)}>
            {kind === "folder" ? (missing ? "Create and use this folder" : "Use this folder") : "Use this file"}
          </Button>
        </>
      }
    >
      <div className="space-y-3 px-5 py-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (address.trim()) load(address, { exact: true });
          }}
        >
          <IconButton
            label="Up one folder"
            variant="secondary"
            disabled={!list?.parent || loading}
            onClick={() => list?.parent && load(list.parent, { exact: true })}
          >
            <ArrowUp size={14} />
          </IconButton>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            spellCheck={false}
            aria-label="Folder path"
            data-autofocus
            className="h-8 min-w-0 flex-1 rounded-control border border-line bg-surface-2 px-2.5 font-mono text-xs text-fg focus:border-accent/60 focus:outline-none"
          />
          <Button type="submit" disabled={loading || !address.trim()}>
            Go
          </Button>
        </form>

        {!!places?.length && (
          <div className="flex flex-wrap gap-1.5">
            {places.map((p) => (
              <Button key={p.path} size="sm" variant="ghost" onClick={() => load(p.path, { exact: true })} title={p.path}>
                {/^[A-Z]:$|^\/$/.test(p.label) ? <HardDrive size={12} aria-hidden /> : <Folder size={12} aria-hidden />}
                {p.label}
              </Button>
            ))}
          </div>
        )}

        <div className="h-72 overflow-y-auto rounded-control border border-line bg-surface-2/50" aria-busy={loading}>
          {loading ? (
            <div className="grid h-full place-items-center text-fg-subtle">
              <Loader2 size={16} className="animate-spin" aria-label="Loading" />
            </div>
          ) : error ? (
            <p className="flex items-start gap-1.5 p-3 text-xs text-amber-300">
              <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />
              <span>
                {error}
                {missing && " Choose it anyway and the app creates it when it saves."}
              </span>
            </p>
          ) : list && list.entries.length === 0 ? (
            <p className="p-3 text-xs text-fg-subtle">
              {kind === "folder" ? "No folders in here." : "No folders or Word files in here."}
            </p>
          ) : (
            <ul className="py-1">
              {list?.entries.map((e) => (
                <li key={e.path}>
                  <button
                    type="button"
                    onClick={() => (e.type === "dir" ? load(e.path, { exact: true }) : setFile(e.path))}
                    onDoubleClick={() => e.type === "file" && onPick(e.path)}
                    className={cn(
                      "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-fg-muted hover:bg-white/5 hover:text-fg",
                      file === e.path && "bg-accent/15 text-fg",
                    )}
                  >
                    {e.type === "dir" ? (
                      <Folder size={14} className="shrink-0 text-accent" aria-hidden />
                    ) : (
                      <FileText size={14} className="shrink-0 text-fg-subtle" aria-hidden />
                    )}
                    <span className="truncate">{e.name}</span>
                  </button>
                </li>
              ))}
              {list?.truncated && <li className="px-3 py-1.5 text-2xs text-fg-subtle">Only the first 1,000 are shown.</li>}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
