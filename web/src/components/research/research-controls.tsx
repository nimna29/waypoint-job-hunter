"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check, Loader2, Pin, PinOff, Trash2, Pencil, X, Archive, ArchiveRestore,
} from "lucide-react";
import type { ResearchStatus, ResearchKind } from "@prisma/client";
import { STATUS_META, STATUS_ORDER, KIND_META, KIND_ORDER, readyDaysLeft } from "@/lib/research";
import { cn } from "@/lib/utils";
import { Button, IconButton } from "../ui";
import { PopoverMenu } from "../popover-menu";
import { Modal } from "../modal";

const field =
  "h-9 w-full rounded-control border border-line bg-surface-2 px-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70";
const labelCls =
  "mb-1 block text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle";

/** One PATCH, used by every control on this page. */
async function patch(researchId: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/research/${researchId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.ok;
}

/* ------------------------------------------------------------------ status */

export function ResearchStatusSelect({
  researchId,
  status,
}: {
  researchId: string;
  status: ResearchStatus;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<ResearchStatus>(status);
  const [pending, start] = useTransition();
  const router = useRouter();
  const btnRef = useRef<HTMLButtonElement>(null);

  async function pick(next: ResearchStatus) {
    setOpen(false);
    setValue(next);
    await patch(researchId, { status: next });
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

      <PopoverMenu anchorRef={btnRef} open={open} onClose={() => setOpen(false)} className="min-w-[220px]">
        <p className="px-3 py-1 text-2xs uppercase tracking-wide text-fg-faint">How ready you are</p>
        {STATUS_ORDER.map((s) => {
          const sm = STATUS_META[s];
          return (
            <button
              key={s}
              onClick={() => pick(s)}
              title={sm.hint}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs transition hover:bg-white/5"
            >
              <span className={cn("inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 ring-1 ring-inset", sm.chip)}>
                <span className={cn("h-1.5 w-1.5 rounded-full", sm.dot)} />
                {sm.label}
              </span>
              {s === value && <Check size={12} className="ml-auto text-emerald-400" />}
            </button>
          );
        })}
      </PopoverMenu>
      <p className="mt-1.5 text-2xs leading-snug text-fg-faint">{m.hint}</p>
    </div>
  );
}

/* ---------------------------------------------------------------- ready by */

export function ReadyByPanel({
  researchId,
  status,
  readyBy,
}: {
  researchId: string;
  status: ResearchStatus;
  readyBy: string | null;
}) {
  const [value, setValue] = useState(readyBy ? readyBy.slice(0, 10) : "");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const left = readyDaysLeft({ readyBy, status });

  async function save(next: string) {
    setValue(next);
    setBusy(true);
    await patch(researchId, { readyBy: next || null });
    setBusy(false);
    router.refresh();
  }

  return (
    <div>
      <label htmlFor="readyBy" className={labelCls}>Ready by</label>
      <div className="flex items-center gap-2">
        <input
          id="readyBy"
          type="date"
          value={value}
          onChange={(e) => save(e.target.value)}
          className={field}
        />
        {busy && <Loader2 size={13} className="shrink-0 animate-spin text-fg-faint" />}
      </div>
      <p
        className={cn(
          "mt-1.5 text-2xs",
          left == null ? "text-fg-faint" : left < 0 ? "text-red-300" : left <= 3 ? "text-amber-300" : "text-fg-subtle",
        )}
      >
        {left == null
          ? status === "DONE"
            ? "Done - no deadline."
            : "No date. Set one when an interview or an opening is booked."
          : left < 0
            ? `${Math.abs(left)} day${left === -1 ? "" : "s"} past the date.`
            : left === 0
              ? "Today."
              : `${left} day${left === 1 ? "" : "s"} to go.`}
      </p>
    </div>
  );
}

/* ----------------------------------------------------------------- details */

export function ResearchDetails({
  researchId,
  research,
}: {
  researchId: string;
  research: {
    title: string;
    company: string;
    kind: ResearchKind;
    summary: string | null;
    location: string | null;
    websiteUrl: string | null;
    careersUrl: string | null;
    linkedinUrl: string | null;
    tags: string[];
  };
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    await patch(researchId, Object.fromEntries(fd.entries()));
    setBusy(false);
    setEditing(false);
    router.refresh();
  }

  if (!editing) {
    const rows: [string, React.ReactNode][] = [
      ["What it is", KIND_META[research.kind].label],
      ["Company", research.company || "-"],
      ["Where", research.location ?? "-"],
      ["Tags", research.tags.length ? research.tags.join(", ") : "-"],
    ];
    return (
      <div>
        <dl className="space-y-1.5 text-xs">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="shrink-0 text-fg-faint">{k}</dt>
              <dd className="truncate text-right text-fg-subtle">{v}</dd>
            </div>
          ))}
        </dl>
        <Button size="sm" className="mt-3 w-full" onClick={() => setEditing(true)}>
          <Pencil size={12} aria-hidden /> Edit details
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={save} className="space-y-2.5">
      <div>
        <label htmlFor="title" className={labelCls}>Title</label>
        <input id="title" name="title" required defaultValue={research.title} className={field} />
      </div>
      <div>
        <label htmlFor="company" className={labelCls}>Company</label>
        <input id="company" name="company" defaultValue={research.company} className={field} />
      </div>
      <div>
        <label htmlFor="kind" className={labelCls}>What it is</label>
        <select id="kind" name="kind" defaultValue={research.kind} className={field}>
          {KIND_ORDER.map((k) => (
            <option key={k} value={k}>{KIND_META[k].label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="summary" className={labelCls}>Why it matters</label>
        <textarea
          id="summary"
          name="summary"
          rows={3}
          defaultValue={research.summary ?? ""}
          className={cn(field, "h-auto py-2")}
        />
      </div>
      <div>
        <label htmlFor="location" className={labelCls}>Where</label>
        <input id="location" name="location" defaultValue={research.location ?? ""} className={field} />
      </div>
      <div>
        <label htmlFor="websiteUrl" className={labelCls}>Website</label>
        <input id="websiteUrl" name="websiteUrl" defaultValue={research.websiteUrl ?? ""} className={field} />
      </div>
      <div>
        <label htmlFor="careersUrl" className={labelCls}>Careers page</label>
        <input id="careersUrl" name="careersUrl" defaultValue={research.careersUrl ?? ""} className={field} />
      </div>
      <div>
        <label htmlFor="linkedinUrl" className={labelCls}>LinkedIn</label>
        <input id="linkedinUrl" name="linkedinUrl" defaultValue={research.linkedinUrl ?? ""} className={field} />
      </div>
      <div>
        <label htmlFor="tags" className={labelCls}>Tags, comma separated</label>
        <input id="tags" name="tags" defaultValue={research.tags.join(", ")} className={field} />
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <Button size="sm" onClick={() => setEditing(false)} disabled={busy}>
          <X size={12} aria-hidden /> Cancel
        </Button>
        <Button variant="primary" size="sm" type="submit" disabled={busy}>
          {busy && <Loader2 size={12} className="animate-spin" aria-hidden />}
          Save
        </Button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------- pin, archive, bin */

export function ResearchPinToggle({ researchId, pinned }: { researchId: string; pinned: boolean }) {
  const [on, setOn] = useState(pinned);
  const router = useRouter();

  async function toggle() {
    const next = !on;
    setOn(next);
    await patch(researchId, { pinned: next });
    router.refresh();
  }

  return (
    <IconButton label={on ? "Unpin" : "Pin to the top"} variant={on ? "secondary" : "ghost"} size="lg" onClick={toggle}>
      {on ? <Pin size={15} className="text-accent" /> : <PinOff size={15} />}
    </IconButton>
  );
}

export function ResearchArchiveToggle({ researchId, archived }: { researchId: string; archived: boolean }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function toggle() {
    setBusy(true);
    await patch(researchId, { archived: !archived });
    setBusy(false);
    router.refresh();
  }

  return (
    <Button size="lg" onClick={toggle} disabled={busy}>
      {archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
      {archived ? "Unarchive" : "Archive"}
    </Button>
  );
}

/**
 * Permanent delete, with what it destroys named. Archive is offered first: a
 * dossier on a company that did not hire them this year is the head start for
 * next year's intake.
 */
export function DeleteResearchButton({
  researchId,
  title,
  links,
  hasNotes,
}: {
  researchId: string;
  title: string;
  links: number;
  hasNotes: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function remove() {
    setBusy(true);
    await fetch(`/api/research/${researchId}`, { method: "DELETE" });
    setBusy(false);
    setOpen(false);
    router.push("/research");
    router.refresh();
  }

  async function archive() {
    setBusy(true);
    await patch(researchId, { archived: true });
    setBusy(false);
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <IconButton label="Delete this research" variant="dangerGhost" size="lg" onClick={() => setOpen(true)}>
        <Trash2 size={15} />
      </IconButton>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        role="alertdialog"
        title="Delete this research?"
        subtitle={title}
        footer={
          <>
            <Button className="mr-auto" onClick={archive} disabled={busy}>
              <Archive size={13} aria-hidden /> Archive instead
            </Button>
            <Button onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button variant="danger" onClick={remove} disabled={busy}>
              {busy && <Loader2 size={13} className="animate-spin" aria-hidden />}
              Delete permanently
            </Button>
          </>
        }
      >
        <div className="space-y-2 px-5 py-4 text-xs leading-relaxed text-fg-muted">
          <p>This removes, for good:</p>
          <ul className="list-disc space-y-0.5 pl-5 text-fg-subtle">
            <li>{hasNotes ? "the research notes" : "an empty note"}</li>
            <li>
              {links === 0
                ? "no links"
                : `${links} link${links === 1 ? "" : "s"} (the jobs, people and certificates themselves stay)`}
            </li>
          </ul>
          <p className="text-fg-faint">There is no undo. Archiving keeps all of it.</p>
        </div>
      </Modal>
    </>
  );
}
