"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check, Loader2, Pin, PinOff, Trash2, Send, CalendarClock, Pencil, X, Archive,
  ArchiveRestore,
} from "lucide-react";
import type { ContactStage, ContactKind, ContactChannel } from "@prisma/client";
import {
  STAGE_META, STAGE_ORDER, KIND_META, CHANNEL_META, followUpDaysLeft,
} from "@/lib/contacts";
import { formatDate, cn } from "@/lib/utils";
import { Button, IconButton } from "../ui";
import { PopoverMenu } from "../popover-menu";
import { Modal } from "../modal";

const field =
  "h-9 w-full rounded-control border border-line bg-surface-2 px-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70";
const labelCls =
  "mb-1 block text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle";

/** One PATCH, used by every control on this page. */
async function patch(contactId: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/contacts/${contactId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.ok;
}

/* ------------------------------------------------------------------- stage */

export function StageSelect({
  contactId,
  stage,
}: {
  contactId: string;
  stage: ContactStage;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<ContactStage>(stage);
  const [pending, start] = useTransition();
  const router = useRouter();
  const btnRef = useRef<HTMLButtonElement>(null);

  async function pick(next: ContactStage) {
    setOpen(false);
    setValue(next);
    await patch(contactId, { stage: next });
    start(() => router.refresh());
  }

  const m = STAGE_META[value];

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

      <PopoverMenu
        anchorRef={btnRef}
        open={open}
        onClose={() => setOpen(false)}
        className="min-w-[220px]"
      >
        <p className="px-3 py-1 text-2xs uppercase tracking-wide text-fg-faint">
          Where the conversation is
        </p>
        {STAGE_ORDER.map((s) => {
          const sm = STAGE_META[s];
          return (
            <button
              key={s}
              onClick={() => pick(s)}
              title={sm.hint}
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
      <p className="mt-1.5 text-2xs leading-snug text-fg-faint">{m.hint}</p>
    </div>
  );
}

/* --------------------------------------------------------------- follow-up */

/**
 * The cadence, as two controls.
 *
 * "Sent a message today" is one press that does four things - stamps the date,
 * counts the message, records the first contact if this was it, and books the
 * next nudge five days out. Four fields filled by hand every time is how a
 * follow-up schedule stops being kept.
 */
export function FollowUpPanel({
  contactId,
  stage,
  archived,
  lastContactedAt,
  nextFollowUpAt,
  messagesSent,
}: {
  contactId: string;
  stage: ContactStage;
  archived: boolean;
  lastContactedAt: string | null;
  nextFollowUpAt: string | null;
  messagesSent: number;
}) {
  const [busy, setBusy] = useState(false);
  const [due, setDue] = useState(nextFollowUpAt ? nextFollowUpAt.slice(0, 10) : "");
  const router = useRouter();

  const daysLeft = followUpDaysLeft({
    stage,
    archived,
    nextFollowUpAt: nextFollowUpAt ?? null,
  });

  async function logIt() {
    setBusy(true);
    await patch(contactId, { logContact: true });
    setBusy(false);
    router.refresh();
  }

  async function setDate(v: string) {
    setDue(v);
    await patch(contactId, { nextFollowUpAt: v || null });
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <Button variant="primary" size="lg" onClick={logIt} disabled={busy} className="w-full">
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Send size={14} aria-hidden />}
        Sent a message today
      </Button>

      <div>
        <label htmlFor="nextFollowUpAt" className={labelCls}>
          Follow up on
        </label>
        <input
          id="nextFollowUpAt"
          type="date"
          value={due}
          onChange={(e) => void setDate(e.target.value)}
          className={field}
        />
        {daysLeft != null && (
          <p
            className={cn(
              "mt-1 flex items-center gap-1 text-2xs",
              daysLeft < 0 ? "text-red-300" : daysLeft === 0 ? "text-amber-300" : "text-fg-faint",
            )}
          >
            <CalendarClock size={11} aria-hidden />
            {daysLeft < 0
              ? `${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? "" : "s"} late`
              : daysLeft === 0
                ? "Due today"
                : `In ${daysLeft} day${daysLeft === 1 ? "" : "s"}`}
          </p>
        )}
      </div>

      <dl className="space-y-1.5 border-t border-line pt-3 text-xs">
        <div className="flex justify-between">
          <dt className="text-fg-faint">Last spoke</dt>
          <dd className="text-fg-subtle">{lastContactedAt ? formatDate(lastContactedAt) : "not yet"}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-fg-faint">Messages sent</dt>
          <dd className="tabular-nums text-fg-subtle">{messagesSent}</dd>
        </div>
      </dl>

      {messagesSent >= 3 && !["REPLIED", "CALL_BOOKED", "REFERRED"].includes(stage) && (
        <p className="rounded-control border border-amber-500/30 bg-amber-500/[0.07] px-2.5 py-2 text-2xs leading-relaxed text-amber-200">
          Three messages with no reply. The playbook says stop here - mark it No reply and put the
          effort into somebody new.
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ fields */

/**
 * The person's details, editable in place.
 *
 * A read-only card would mean going back to Claude Code to correct a job title,
 * and the whole point of the tab is that they keep it themselves while they research.
 */
export function ContactDetails({
  contactId,
  contact,
}: {
  contactId: string;
  contact: {
    role: string | null;
    company: string;
    location: string | null;
    kind: ContactKind;
    channel: ContactChannel;
    profileUrl: string | null;
    email: string | null;
    phone: string | null;
    companyUrl: string | null;
    companyLinkedin: string | null;
  };
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const fd = new FormData(e.currentTarget);
    await patch(contactId, Object.fromEntries(fd.entries()));
    setBusy(false);
    setEditing(false);
    router.refresh();
  }

  if (!editing) {
    const rows: [string, React.ReactNode][] = [
      ["Role", contact.role ?? "-"],
      ["Company", contact.company || "-"],
      ["Where", contact.location ?? "-"],
      ["Tier", KIND_META[contact.kind].label],
      ["Reached by", CHANNEL_META[contact.channel]],
      ["Email", contact.email ?? "-"],
      ["Phone", contact.phone ?? "-"],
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
        <label htmlFor="role" className={labelCls}>Role</label>
        <input id="role" name="role" defaultValue={contact.role ?? ""} className={field} />
      </div>
      <div>
        <label htmlFor="company" className={labelCls}>Company</label>
        <input id="company" name="company" defaultValue={contact.company} className={field} />
      </div>
      <div>
        <label htmlFor="location" className={labelCls}>Where they are</label>
        <input id="location" name="location" defaultValue={contact.location ?? ""} className={field} />
      </div>
      <div>
        <label htmlFor="kind" className={labelCls}>Tier</label>
        <select id="kind" name="kind" defaultValue={contact.kind} className={field}>
          {(Object.keys(KIND_META) as ContactKind[]).map((k) => (
            <option key={k} value={k}>{KIND_META[k].label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="channel" className={labelCls}>Reached by</label>
        <select id="channel" name="channel" defaultValue={contact.channel} className={field}>
          {(Object.keys(CHANNEL_META) as ContactChannel[]).map((k) => (
            <option key={k} value={k}>{CHANNEL_META[k]}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="profileUrl" className={labelCls}>Their LinkedIn</label>
        <input id="profileUrl" name="profileUrl" defaultValue={contact.profileUrl ?? ""} className={field} placeholder="linkedin.com/in/…" />
      </div>
      <div>
        <label htmlFor="email" className={labelCls}>Email</label>
        <input id="email" name="email" type="email" defaultValue={contact.email ?? ""} className={field} />
      </div>
      <div>
        <label htmlFor="phone" className={labelCls}>Phone</label>
        <input id="phone" name="phone" defaultValue={contact.phone ?? ""} className={field} />
      </div>
      <div>
        <label htmlFor="companyUrl" className={labelCls}>Company website</label>
        <input id="companyUrl" name="companyUrl" defaultValue={contact.companyUrl ?? ""} className={field} placeholder="ncratleos.com" />
      </div>
      <div>
        <label htmlFor="companyLinkedin" className={labelCls}>Company LinkedIn</label>
        <input id="companyLinkedin" name="companyLinkedin" defaultValue={contact.companyLinkedin ?? ""} className={field} placeholder="linkedin.com/company/…" />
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

export function ContactPinToggle({ contactId, pinned }: { contactId: string; pinned: boolean }) {
  const [on, setOn] = useState(pinned);
  const router = useRouter();

  async function toggle() {
    const next = !on;
    setOn(next);
    await patch(contactId, { pinned: next });
    router.refresh();
  }

  return (
    <IconButton
      label={on ? "Unpin" : "Pin to the top"}
      variant={on ? "secondary" : "ghost"}
      size="lg"
      onClick={toggle}
    >
      {on ? <Pin size={15} className="text-accent" /> : <PinOff size={15} />}
    </IconButton>
  );
}

export function ContactArchiveToggle({
  contactId,
  archived,
}: {
  contactId: string;
  archived: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function toggle() {
    setBusy(true);
    await patch(contactId, { archived: !archived });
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
 * Permanent delete, with the research it destroys named in the dialog.
 *
 * Archive is offered first and on purpose: a thread that went nowhere is still
 * the record of an hour of research, and re-doing it in six weeks is the cost
 * of a delete they did not think about.
 */
export function DeleteContactButton({
  contactId,
  name,
  company,
  jobCount,
  hasNotes,
}: {
  contactId: string;
  name: string;
  company: string;
  jobCount: number;
  hasNotes: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function remove() {
    setBusy(true);
    await fetch(`/api/contacts/${contactId}`, { method: "DELETE" });
    setBusy(false);
    setOpen(false);
    router.push("/network");
    router.refresh();
  }

  async function archive() {
    setBusy(true);
    await patch(contactId, { archived: true });
    setBusy(false);
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <IconButton label="Delete this contact" variant="dangerGhost" size="lg" onClick={() => setOpen(true)}>
        <Trash2 size={15} />
      </IconButton>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        role="alertdialog"
        title="Delete this contact?"
        subtitle={`${name}${company ? ` · ${company}` : ""}`}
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
            <li>{hasNotes ? "your notes and the company research on them" : "an empty note"}</li>
            <li>
              {jobCount === 0
                ? "no job links"
                : `${jobCount} job link${jobCount === 1 ? "" : "s"} (the jobs themselves stay on the board)`}
            </li>
            <li>the record of what you said and when</li>
          </ul>
          <p className="text-fg-faint">There is no undo. Archiving keeps all of it.</p>
        </div>
      </Modal>
    </>
  );
}
