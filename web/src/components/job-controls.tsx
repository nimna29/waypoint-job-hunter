"use client";

import { useState, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Upload, FileText, ImageIcon, Trash2, Loader2, Pin, PinOff,
  Pencil, Check, X, Paperclip, ClipboardList, Square, CheckSquare, ArrowLeftRight,
} from "lucide-react";
import type { Status, Attachment, JobTrack } from "@prisma/client";

/* What the panel actually renders. Deliberately NOT the whole Attachment row:
   `data` holds the file bytes, and passing those from a server component into
   this client one broke the RSC response once two PDFs were attached. */
type AttachmentRow = Pick<Attachment, "id" | "kind" | "filename" | "mimeType" | "size"> & {
  hasText: boolean;
};
import { STATUS_ORDER, STATUS_META, assignmentDaysLeft } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { Button, IconButton, Panel } from "./ui";
import { PopoverMenu } from "./popover-menu";

/* ------------------------------------------------------------------ status */

export function StatusSelect({
  jobId,
  status,
}: {
  jobId: string;
  status: Status;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<Status>(status);
  const [pending, start] = useTransition();
  const router = useRouter();
  const btnRef = useRef<HTMLButtonElement>(null);

  async function pick(next: Status) {
    setOpen(false);
    setValue(next);
    await fetch(`/api/jobs/${jobId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    start(() => router.refresh());
  }

  const m = STATUS_META[value];

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium ring-1 ring-inset transition hover:brightness-125",
          m.chip,
        )}
      >
        <span className={cn("h-1.5 w-1.5 rounded-full", m.dot)} />
        {m.label}
        {pending && <Loader2 size={11} className="ml-auto animate-spin" />}
      </button>

      {/* In a portal, not in the panel. The panel clips its own contents, and
          it was cutting the list off after four of the nine statuses. */}
      <PopoverMenu
        anchorRef={btnRef}
        open={open}
        onClose={() => setOpen(false)}
        className="min-w-[180px]"
      >
        <p className="px-3 py-1 text-2xs uppercase tracking-wide text-fg-faint">
          Select an option
        </p>
        {STATUS_ORDER.map((s) => {
          const sm = STATUS_META[s];
          return (
            <button
              key={s}
              onClick={() => pick(s)}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs transition hover:bg-white/5"
            >
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 ring-1 ring-inset",
                  sm.chip,
                )}
              >
                <span className={cn("h-1.5 w-1.5 rounded-full", sm.dot)} />
                {sm.label}
              </span>
              {s === value && <Check size={12} className="ml-auto text-emerald-400" />}
            </button>
          );
        })}
      </PopoverMenu>
    </div>
  );
}

/* --------------------------------------------------------------------- pin */

export function PinToggle({ jobId, pinned }: { jobId: string; pinned: boolean }) {
  const [on, setOn] = useState(pinned);
  const router = useRouter();

  async function toggle() {
    const next = !on;
    setOn(next);
    await fetch(`/api/jobs/${jobId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned: next }),
    });
    router.refresh();
  }

  return (
    <IconButton
      label={on ? "Unpin this job" : "Pin this job to the top of the table"}
      aria-pressed={on}
      variant="secondary"
      size="lg"
      onClick={toggle}
      className={cn(on && "text-amber-300 ring-amber-500/40")}
    >
      {on ? <Pin size={14} /> : <PinOff size={14} />}
    </IconButton>
  );
}

/* ------------------------------------------------------------------- track */

/**
 * Move a job to the other side of the search - IT or Other jobs.
 *
 * For the job that landed on the wrong board: a "Maintenance Technician" that
 * turns out to be a workshop role, or a warehouse systems post that is really
 * IT. The category is left alone; the dashboard filters on the side, and a
 * stale category only shows as a chip until it is rescored.
 */
export function MoveTrackButton({ jobId, track }: { jobId: string; track: JobTrack }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const target: JobTrack = track === "IT" ? "OTHER" : "IT";

  async function move() {
    setBusy(true);
    try {
      await fetch(`/api/jobs/${jobId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ track: target }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const label = target === "OTHER" ? "Move to Other jobs" : "Move to IT";
  return (
    <IconButton
      label={`${label} - it will then show on that side of the dashboard`}
      variant="secondary"
      size="lg"
      onClick={move}
      disabled={busy}
    >
      {busy ? <Loader2 size={14} className="animate-spin" /> : <ArrowLeftRight size={14} />}
    </IconButton>
  );
}

/* -------------------------------------------------------------- assignment */

/**
 * The take-home task an employer sets after an application goes in.
 *
 * Added 2026-09-01, because an assignment arrives by email
 * and then lives nowhere: the board tracked the application but not the piece
 * of work owed back, so the only reminder was the inbox.
 *
 * Three states, not two. Un-ticked is the normal case and renders one quiet
 * line. Ticked and unsubmitted is the state that matters, so it opens a due
 * date and a note and turns amber, or red once the date has passed. Ticked and
 * submitted keeps the record without counting against them anywhere.
 */
export function AssignmentPanel({
  jobId,
  hasAssignment,
  assignmentNote,
  assignmentDueAt,
  assignmentDoneAt,
}: {
  jobId: string;
  hasAssignment: boolean;
  assignmentNote: string | null;
  assignmentDueAt: string | null;
  assignmentDoneAt: string | null;
}) {
  const [on, setOn] = useState(hasAssignment);
  const [due, setDue] = useState(assignmentDueAt?.slice(0, 10) ?? "");
  const [note, setNote] = useState(assignmentNote ?? "");
  const [doneAt, setDoneAt] = useState(assignmentDoneAt);
  const [pending, start] = useTransition();
  const router = useRouter();

  async function patch(body: Record<string, unknown>) {
    await fetch(`/api/jobs/${jobId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    start(() => router.refresh());
  }

  const daysLeft = assignmentDaysLeft({
    hasAssignment: on,
    assignmentDueAt: due || null,
    assignmentDoneAt: doneAt,
  });
  const overdue = daysLeft !== null && daysLeft < 0;
  const done = Boolean(doneAt);

  return (
    <div
      className={cn(
        "rounded-lg border px-3.5 py-3 transition",
        on && !done && overdue
          ? "border-red-500/40 bg-red-500/5"
          : on && !done
            ? "border-amber-500/40 bg-amber-500/5"
            : "border-line bg-surface",
      )}
    >
      <label className="flex cursor-pointer items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => {
            const next = !on;
            setOn(next);
            if (!next) {
              setDue("");
              setNote("");
              setDoneAt(null);
            }
            patch({ hasAssignment: next });
          }}
          className={cn(
            "transition",
            on ? "text-amber-300" : "text-fg-subtle hover:text-fg",
          )}
          title={on ? "No assignment for this job" : "Mark that an assignment is to be done"}
        >
          {on ? <CheckSquare size={15} /> : <Square size={15} />}
        </button>
        <ClipboardList size={13} className={on ? "text-amber-300" : "text-fg-subtle"} />
        <span className={cn("font-medium", on ? "text-fg" : "text-fg-subtle")}>
          Assignment to do
        </span>
        {pending && <Loader2 size={11} className="animate-spin text-fg-subtle" />}
      </label>

      {on && (
        <div className="mt-2.5 space-y-2">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => patch({ assignmentNote: note })}
            placeholder="What was set - a take-home task, a test, a written exercise"
            className="w-full rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-xs text-fg placeholder:text-fg-faint"
          />
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-fg-subtle">Due</span>
            <input
              type="date"
              value={due}
              onChange={(e) => {
                setDue(e.target.value);
                patch({ assignmentDueAt: e.target.value || null });
              }}
              className="rounded-md border border-line bg-surface-2 px-2 py-1 text-xs text-fg"
            />
            {!done && daysLeft !== null && (
              <span className={overdue ? "text-red-300" : "text-amber-300"}>
                {overdue
                  ? `${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? "" : "s"} overdue`
                  : daysLeft === 0
                    ? "due today"
                    : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                const next = done ? null : new Date().toISOString();
                setDoneAt(next);
                patch({ assignmentDone: done ? false : true });
              }}
              className={cn(
                "ml-auto rounded-md px-2.5 py-1 text-xs ring-1 ring-inset transition",
                done
                  ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30"
                  : "bg-white/5 text-fg-muted ring-white/10 hover:bg-white/10",
              )}
            >
              {done ? "Submitted" : "Mark submitted"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- description */

/**
 * Full-width job-description panel.
 *
 * The header row and the editor live in the SAME component so the textarea can
 * span the whole card. Previously the editor was dropped into the header's
 * `flex justify-between` row, which squeezed it into a narrow right-hand column.
 *
 * `html` is the description already rendered to HTML on the server, so the
 * markdown renderer never has to ship to the browser.
 */
export function DescriptionPanel({
  jobId,
  description,
  html,
}: {
  jobId: string;
  description: string | null;
  html: string;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: value }),
      });
      if (!res.ok) throw new Error("Could not save the description");
      setEditing(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  const words = value.trim().split(/\s+/).filter(Boolean).length;

  return (
    <Panel
      title="Job description"
      icon={<FileText size={13} aria-hidden />}
      action={
        !editing && (
          <Button size="sm" onClick={() => setEditing(true)}>
            <Pencil size={11} aria-hidden /> {description ? "Edit" : "Paste description"}
          </Button>
        )
      }
      bodyClassName="p-5"
    >
      {editing ? (
        <div className="space-y-2">
          <textarea
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={22}
            autoFocus
            spellCheck={false}
            placeholder="Paste the full job description here. Markdown is supported. This is what Claude reads to score the fit and tailor your CV."
            className="block w-full resize-y rounded-lg border border-line bg-surface-2 px-3.5 py-3 font-mono text-xs leading-relaxed text-fg outline-none placeholder:text-fg-faint focus:border-sky-500/60"
          />
          {error && (
            <p className="rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-2xs text-red-300">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={save}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-md bg-sky-500/90 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-400 disabled:opacity-50"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save
            </button>
            <button
              onClick={() => {
                setValue(description ?? "");
                setEditing(false);
                setError(null);
              }}
              className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs text-fg-subtle transition hover:text-fg"
            >
              <X size={12} /> Cancel
            </button>
            <span className="ml-auto text-2xs tabular-nums text-fg-faint">{words} words</span>
          </div>
        </div>
      ) : html ? (
        <div className="prose-jd" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <p className="rounded-control border border-dashed border-line px-4 py-8 text-center text-xs text-fg-subtle">
          No description saved yet. Paste it in, or upload the job-description PDF on the right.
          The fit score is only trustworthy once this is filled in.
        </p>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------- attachments */

const KIND_LABEL: Record<string, string> = {
  JOB_DESCRIPTION_PDF: "Job description",
  SCREENSHOT: "Screenshot",
  TAILORED_CV: "Tailored CV",
  COVER_LETTER: "Cover letter",
  CORRESPONDENCE: "Correspondence",
  OTHER: "Other",
};

export function AttachmentsPanel({
  jobId,
  attachments,
}: {
  jobId: string;
  attachments: AttachmentRow[];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState("JOB_DESCRIPTION_PDF");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function upload(files: FileList | File[]) {
    if (!files || files.length === 0) return;
    setBusy(true);
    setError(null);
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("file", f));
    fd.append("kind", kind);
    try {
      const res = await fetch(`/api/jobs/${jobId}/attachments`, { method: "POST", body: fd });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Upload failed");
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function remove(id: string) {
    await fetch(`/api/attachments/${id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          className="h-7 rounded-md border border-line bg-surface-2 px-2 text-2xs text-fg-muted outline-none"
        >
          {Object.entries(KIND_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void upload(e.dataTransfer.files); }}
        onClick={() => inputRef.current?.click()}
        className={cn(
          "cursor-pointer rounded-lg border border-dashed px-4 py-6 text-center transition",
          dragging
            ? "border-sky-500/60 bg-sky-500/5"
            : "border-line hover:border-line-2",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.avif,.txt,.md,.doc,.docx"
          onChange={(e) => e.target.files && void upload(e.target.files)}
        />
        {busy ? (
          <Loader2 size={18} className="mx-auto animate-spin text-sky-400" />
        ) : (
          <Upload size={18} className="mx-auto text-fg-faint" />
        )}
        <p className="mt-2 text-xs text-fg-subtle">
          Drop a PDF or image, or click to browse
        </p>
        <p className="mt-0.5 text-2xs text-fg-faint">
          Saved to <code className="text-fg-subtle">data/uploads/</code> so Claude can read it
        </p>
      </div>

      {error && (
        <p className="rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-2xs text-red-300">
          {error}
        </p>
      )}

      {attachments.length > 0 && (
        <ul className="space-y-1.5">
          {attachments.map((a) => {
            const isImage = a.mimeType.startsWith("image/");
            return (
              <li
                key={a.id}
                className="group flex items-center gap-2.5 rounded-lg border border-line bg-surface-2 px-2.5 py-2"
              >
                {isImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/attachments/${a.id}`}
                    alt={a.filename}
                    className="h-9 w-9 shrink-0 rounded object-cover"
                  />
                ) : (
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded bg-white/5 text-fg-subtle">
                    {a.mimeType === "application/pdf" ? <FileText size={15} /> : <Paperclip size={15} />}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <a
                    href={`/api/attachments/${a.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate text-xs text-fg hover:text-sky-300"
                  >
                    {a.filename}
                  </a>
                  <p className="text-2xs text-fg-faint">
                    {KIND_LABEL[a.kind]} · {(a.size / 1024).toFixed(0)} KB
                    {a.hasText ? " · text extracted" : ""}
                  </p>
                </div>
                {/* Hidden until the row is hovered, but never hidden from the
                    keyboard - focus-visible brings it back. */}
                <IconButton
                  label={`Delete ${a.filename}`}
                  size="sm"
                  variant="dangerGhost"
                  onClick={() => remove(a.id)}
                  className="opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <Trash2 size={13} />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}

      {attachments.length === 0 && (
        <p className="flex items-center gap-1.5 text-2xs text-fg-faint">
          <ImageIcon size={11} /> No files yet
        </p>
      )}
    </div>
  );
}
