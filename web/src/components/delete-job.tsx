"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Loader2, AlertTriangle, Archive } from "lucide-react";
import { Button, IconButton } from "./ui";
import { Modal } from "./modal";

/**
 * Deleting a job is permanent - the row, its notes, its uploaded PDFs and any
 * generated cover letter all go with it - so it always goes through a
 * confirmation that names the job being deleted.
 *
 * Archiving is offered alongside it, because "I don't want to see this any
 * more" is usually what is meant, and an archived job can come back.
 */
export function DeleteJobButton({
  jobId,
  title,
  company,
  variant = "icon",
  attachmentCount = 0,
  documentCount = 0,
  hasNotes = false,
  /** Detail page: go back to the dashboard afterwards. Table: just refresh. */
  redirectTo,
}: {
  jobId: string;
  title: string;
  company?: string | null;
  variant?: "icon" | "button";
  attachmentCount?: number;
  documentCount?: number;
  hasNotes?: boolean;
  redirectTo?: string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function confirmDelete() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Could not delete this job");
      }
      setOpen(false);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete this job");
    } finally {
      setBusy(false);
    }
  }

  async function archiveInstead() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ARCHIVED" }),
      });
      if (!res.ok) throw new Error("Could not archive this job");
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not archive this job");
    } finally {
      setBusy(false);
    }
  }

  const losing = [
    attachmentCount > 0 && `${attachmentCount} uploaded file${attachmentCount === 1 ? "" : "s"}`,
    documentCount > 0 && `${documentCount} generated document${documentCount === 1 ? "" : "s"}`,
    hasNotes && "your notes",
  ].filter(Boolean) as string[];

  return (
    <>
      {variant === "icon" ? (
        <IconButton
          label={`Delete ${title}`}
          size="sm"
          variant="dangerGhost"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen(true);
          }}
        >
          <Trash2 size={13} />
        </IconButton>
      ) : (
        <Button variant="dangerGhost" size="lg" onClick={() => setOpen(true)}>
          <Trash2 size={14} aria-hidden /> Delete
        </Button>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        role="alertdialog"
        title="Delete this job?"
        icon={<AlertTriangle size={16} className="text-red-400" aria-hidden />}
        footer={
          <>
            {/* Cancel takes the focus, not "Delete permanently".
                The dialog used to open with the destructive button focused, so
                an Enter pressed out of habit - to dismiss what looked like a
                prompt - deleted the job, its notes and its uploaded PDFs with
                no undo. A confirmation opens on its safe answer. */}
            <Button size="lg" onClick={() => setOpen(false)} disabled={busy} data-autofocus>
              Cancel
            </Button>
            <Button size="lg" onClick={archiveInstead} disabled={busy}>
              <Archive size={13} aria-hidden /> Archive
            </Button>
            <Button variant="danger" size="lg" onClick={confirmDelete} disabled={busy}>
              {busy ? (
                <Loader2 size={13} className="animate-spin" aria-hidden />
              ) : (
                <Trash2 size={13} aria-hidden />
              )}
              Delete permanently
            </Button>
          </>
        }
      >
        <div className="space-y-3 px-5 py-4">
          <div className="rounded-control border border-line bg-surface-2 px-3 py-2.5">
            <p className="text-base font-medium text-fg">{title}</p>
            {company && <p className="text-xs text-fg-subtle">{company}</p>}
          </div>

          <p className="text-xs leading-relaxed text-fg-muted">
            This removes the job from the board permanently and cannot be undone.
            {losing.length > 0 && (
              <>
                {" "}
                It also deletes <span className="font-medium text-fg">{losing.join(", ")}</span>.
              </>
            )}
          </p>

          <p className="flex items-start gap-2 rounded-control border border-line px-3 py-2 text-xs leading-relaxed text-fg-subtle">
            <Archive size={13} className="mt-0.5 shrink-0 text-fg-faint" aria-hidden />
            <span>
              If you only want it off the board, archive it instead - it stays searchable and stops
              a future search from re-adding it as new.
            </span>
          </p>

          {error && (
            <p
              role="alert"
              className="rounded-control border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-300"
            >
              {error}
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}
