"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus, Loader2 } from "lucide-react";
import type { ContactKind, ContactChannel, ContactStage } from "@prisma/client";
import { KIND_META, CHANNEL_META, STAGE_ORDER, STAGE_META, defaultFollowUpDate } from "@/lib/contacts";
import { Button } from "../ui";
import { Modal } from "../modal";

const field =
  "h-9 w-full rounded-control border border-line bg-surface-2 px-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70";
const labelCls =
  "mb-1 block text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle";

function Field({
  label,
  name,
  hint,
  className,
  children,
}: {
  label: string;
  name: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={name} className={labelCls}>
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-2xs text-fg-faint">{hint}</p>}
    </div>
  );
}

/**
 * Add somebody to the network.
 *
 * The name is the only requirement, for the same reason the job dialog needs
 * only a title: they add a person at the moment they hear of them - often with a
 * phone in one hand - and the research follows afterwards in the notes.
 *
 * `jobId` is passed when this is opened from a job page, so a recruiter who
 * emailed about one specific role arrives already attached to it.
 */
export function AddContactDialog({
  jobId,
  defaultCompany,
  label = "Add a contact",
  variant = "primary",
  size = "lg",
}: {
  jobId?: string;
  defaultCompany?: string;
  label?: string;
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const payload: Record<string, unknown> = Object.fromEntries(fd.entries());
    if (jobId) payload.jobId = jobId;

    try {
      const res = await fetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to save");
      setOpen(false);
      // From a job page, stay on the job - they were in the middle of something.
      if (jobId) router.refresh();
      else router.push(`/network/${json.contact.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>
        <UserPlus size={size === "sm" ? 12 : 15} aria-hidden /> {label}
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        size="lg"
        icon={<UserPlus size={15} aria-hidden />}
        title="Add a person or a company"
        subtitle="A name is all you need. For a company, put its name here and set the tier to Company."
      >
        <form onSubmit={submit} className="space-y-4 px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name (required)" name="name">
              <input id="name" name="name" required data-autofocus className={field} placeholder="Jane Smith" />
            </Field>
            <Field label="Their role" name="role">
              <input id="role" name="role" className={field} placeholder="Security Software Engineer" />
            </Field>
            <Field label="Company" name="company">
              <input
                id="company"
                name="company"
                defaultValue={defaultCompany ?? ""}
                className={field}
                placeholder="Acme Ltd"
              />
            </Field>
            <Field label="Where they are" name="location">
              <input id="location" name="location" className={field} placeholder="Town or city" />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Tier" name="kind" hint="Alumni replies at 40-55%. A cold ask, under 3%.">
              <select id="kind" name="kind" defaultValue="ALUMNI" className={field}>
                {(Object.keys(KIND_META) as ContactKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_META[k].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Reached by" name="channel">
              <select id="channel" name="channel" defaultValue="LINKEDIN" className={field}>
                {(Object.keys(CHANNEL_META) as ContactChannel[]).map((k) => (
                  <option key={k} value={k}>
                    {CHANNEL_META[k]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Stage" name="stage">
              <select id="stage" name="stage" defaultValue="TO_CONTACT" className={field}>
                {STAGE_ORDER.map((s: ContactStage) => (
                  <option key={s} value={s}>
                    {STAGE_META[s].label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Their LinkedIn"
              name="profileUrl"
              className="sm:col-span-2"
              hint="The profile you will open to send the request."
            >
              <input id="profileUrl" name="profileUrl" className={field} placeholder="linkedin.com/in/jane-smith" />
            </Field>
            <Field label="Email" name="email">
              <input id="email" name="email" type="email" className={field} />
            </Field>
            <Field label="Phone" name="phone">
              <input id="phone" name="phone" className={field} />
            </Field>
            <Field label="Company website" name="companyUrl">
              <input id="companyUrl" name="companyUrl" className={field} placeholder="ncratleos.com" />
            </Field>
            <Field label="Company LinkedIn" name="companyLinkedin">
              <input id="companyLinkedin" name="companyLinkedin" className={field} placeholder="linkedin.com/company/…" />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Follow up on"
              name="nextFollowUpAt"
              hint="4-7 days is the cadence that gets replies. Clear it if they are not on one yet."
            >
              <input
                id="nextFollowUpAt"
                name="nextFollowUpAt"
                type="date"
                defaultValue={defaultFollowUpDate()}
                className={field}
              />
            </Field>
            {jobId && (
              <Field label="Why they matter to this job" name="jobNote">
                <input
                  id="jobNote"
                  name="jobNote"
                  className={field}
                  placeholder="Recruiter who emailed about this role"
                />
              </Field>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-control border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
            <p className="mr-auto max-w-sm text-2xs leading-relaxed text-fg-faint">
              {jobId
                ? "They will be linked to this job straight away."
                : "Nothing here contacts anybody. Every message is one you send yourself."}
            </p>
            <Button size="lg" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" size="lg" type="submit" disabled={busy}>
              {busy && <Loader2 size={14} className="animate-spin" aria-hidden />}
              Save contact
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
