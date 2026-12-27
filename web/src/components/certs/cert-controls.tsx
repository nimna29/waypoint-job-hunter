"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check, Loader2, Pin, PinOff, Archive, ArchiveRestore, Trash2, CalendarClock,
  BadgePoundSterling, Timer,
} from "lucide-react";
import type { CertStatus } from "@prisma/client";
import { STATUS_META, STATUS_ORDER, daysUntil } from "@/lib/certs";
import { formatDate, cn } from "@/lib/utils";
import { Button, IconButton } from "../ui";
import { PopoverMenu } from "../popover-menu";
import { Modal } from "../modal";

const field =
  "h-9 w-full rounded-control border border-line bg-surface-2 px-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70";
const labelCls = "mb-1 block text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle";

/** One PATCH, used by every control on this page. */
async function patch(certId: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/certifications/${certId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.ok;
}

/* ------------------------------------------------------------------ status */

export function CertStatusSelect({
  certId,
  status,
  compact,
}: {
  certId: string;
  status: CertStatus;
  /** On a list row rather than in the sidebar - no explanatory line underneath. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<CertStatus>(status);
  const [pending, start] = useTransition();
  const router = useRouter();
  const btnRef = useRef<HTMLButtonElement>(null);

  async function pick(next: CertStatus) {
    setOpen(false);
    setValue(next);
    await patch(certId, { status: next });
    start(() => router.refresh());
  }

  const m = STATUS_META[value];

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium ring-1 ring-inset transition hover:brightness-125",
          compact ? "" : "w-full",
          m.chip,
        )}
      >
        <span className={cn("h-1.5 w-1.5 rounded-full", m.dot)} />
        {m.label}
        {pending && <Loader2 size={11} className="ml-auto animate-spin" />}
      </button>

      <PopoverMenu anchorRef={btnRef} open={open} onClose={() => setOpen(false)} className="min-w-[200px]">
        <p className="px-3 py-1 text-2xs uppercase tracking-wide text-fg-faint">Where you are with it</p>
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

/* -------------------------------------------------------------------- plan */

/**
 * The dates and the money.
 *
 * Deliberately four small fields rather than a form with a save button: every
 * one of them is something they will change once, months apart, and a form that
 * has to be submitted is a form that gets abandoned with the date half typed.
 *
 * `costPaidGbp` is separate from the catalogue price on purpose. The list price
 * is what the vendor says; what they paid is what a voucher, a training day or
 * academic pricing actually cost them, and that is the number worth keeping.
 */
export function CertPlanPanel({
  certId,
  targetDate,
  bookedFor,
  passedAt,
  costPaidGbp,
  hoursDone,
  status,
}: {
  certId: string;
  targetDate: string | null;
  bookedFor: string | null;
  passedAt: string | null;
  costPaidGbp: number | null;
  hoursDone: number;
  status: CertStatus;
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [saving, setSaving] = useState<string | null>(null);

  const iso = (d: string | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");

  async function save(fieldName: string, value: unknown) {
    setSaving(fieldName);
    await patch(certId, { [fieldName]: value });
    setSaving(null);
    start(() => router.refresh());
  }

  const untilExam = daysUntil(bookedFor);
  const untilTarget = daysUntil(targetDate);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor={`target-${certId}`}>
            Target
          </label>
          <input
            id={`target-${certId}`}
            type="date"
            defaultValue={iso(targetDate)}
            onChange={(e) => save("targetDate", e.target.value)}
            className={field}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor={`booked-${certId}`}>
            Exam booked for
          </label>
          <input
            id={`booked-${certId}`}
            type="date"
            defaultValue={iso(bookedFor)}
            onChange={(e) => save("bookedFor", e.target.value)}
            className={field}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor={`paid-${certId}`}>
            What it cost you
          </label>
          <div className="relative">
            <BadgePoundSterling
              size={13}
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint"
            />
            <input
              id={`paid-${certId}`}
              type="number"
              min={0}
              inputMode="numeric"
              placeholder="0"
              defaultValue={costPaidGbp ?? ""}
              onBlur={(e) => save("costPaidGbp", e.target.value === "" ? null : e.target.value)}
              className={cn(field, "pl-7")}
            />
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor={`hours-${certId}`}>
            Hours studied
          </label>
          <div className="relative">
            <Timer
              size={13}
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint"
            />
            <input
              id={`hours-${certId}`}
              type="number"
              min={0}
              inputMode="numeric"
              defaultValue={hoursDone || ""}
              placeholder="0"
              onBlur={(e) => save("hoursDone", e.target.value || 0)}
              className={cn(field, "pl-7")}
            />
          </div>
        </div>
      </div>

      <p className="flex items-center gap-1.5 text-2xs text-fg-faint">
        {saving ? (
          <>
            <Loader2 size={10} className="animate-spin" aria-hidden /> saving {saving}
          </>
        ) : status === "PASSED" && passedAt ? (
          <>
            <Check size={10} className="text-emerald-400" aria-hidden /> passed {formatDate(passedAt)} - add it to
            the CV certification bank
          </>
        ) : untilExam != null ? (
          <>
            <CalendarClock size={10} aria-hidden />
            {untilExam < 0
              ? `exam date was ${Math.abs(untilExam)} days ago`
              : untilExam === 0
                ? "exam is today"
                : `exam in ${untilExam} days`}
          </>
        ) : untilTarget != null ? (
          <>
            <CalendarClock size={10} aria-hidden />
            {untilTarget < 0 ? `target passed ${Math.abs(untilTarget)} days ago` : `target in ${untilTarget} days`}
          </>
        ) : (
          "no dates set - a certificate with no date is a wish"
        )}
      </p>
    </div>
  );
}

/* ---------------------------------------------------------- pin / archive */

export function CertPinToggle({ certId, pinned }: { certId: string; pinned: boolean }) {
  const [on, setOn] = useState(pinned);
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <IconButton
      label={on ? "Unpin" : "Pin to the top"}
      onClick={async () => {
        setOn(!on);
        await patch(certId, { pinned: !on });
        start(() => router.refresh());
      }}
      className={on ? "text-accent" : undefined}
    >
      {pending ? <Loader2 size={14} className="animate-spin" /> : on ? <Pin size={14} /> : <PinOff size={14} />}
    </IconButton>
  );
}

export function CertArchiveToggle({ certId, archived }: { certId: string; archived: boolean }) {
  const [on, setOn] = useState(archived);
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <IconButton
      label={on ? "Bring it back" : "Archive - keep the notes, hide the card"}
      onClick={async () => {
        setOn(!on);
        await patch(certId, { archived: !on });
        start(() => router.refresh());
      }}
    >
      {pending ? (
        <Loader2 size={14} className="animate-spin" />
      ) : on ? (
        <ArchiveRestore size={14} />
      ) : (
        <Archive size={14} />
      )}
    </IconButton>
  );
}

/**
 * Delete, and it says plainly which of the two things will happen.
 *
 * A certificate that came from a content file cannot really be deleted - the
 * next `cert:seed` would recreate it - so the API archives it instead. Saying
 * that in the dialog is better than doing something different from what the
 * button promised.
 */
export function DeleteCertButton({
  certId,
  name,
  fromFile,
  hasNotes,
}: {
  certId: string;
  name: string;
  fromFile: boolean;
  hasNotes: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function go() {
    setBusy(true);
    const res = await fetch(`/api/certifications/${certId}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return;
    setOpen(false);
    router.push("/certifications");
    router.refresh();
  }

  return (
    <>
      <IconButton label="Remove" onClick={() => setOpen(true)} className="hover:text-red-300">
        <Trash2 size={14} />
      </IconButton>
      <Modal open={open} onClose={() => setOpen(false)} title={fromFile ? "Archive this?" : "Delete this?"}>
        <p className="text-sm text-fg-muted">
          <span className="font-medium text-fg">{name}</span>
          {fromFile ? (
            <>
              {" "}
              came from the content files, so it will be <span className="text-fg">archived</span> rather than
              deleted - a re-seed would bring a deleted one straight back.
              {hasNotes ? " Your notes on it are kept." : ""}
            </>
          ) : (
            <>
              {" "}
              will be deleted permanently{hasNotes ? ", along with your notes on it" : ""}. There is no undo.
            </>
          )}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={go} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : fromFile ? "Archive it" : "Delete it"}
          </Button>
        </div>
      </Modal>
    </>
  );
}
