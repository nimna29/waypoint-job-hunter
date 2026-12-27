"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpenText, Loader2 } from "lucide-react";
import type { ResearchKind } from "@prisma/client";
import { KIND_META, KIND_ORDER } from "@/lib/research";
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
 * Start a dossier.
 *
 * The title is the only requirement. Opened from a job, a person or a
 * certificate, it carries that record's id and arrives already linked to it,
 * and it goes straight to the new dossier - the point of pressing it is to
 * start writing.
 */
export function AddResearchDialog({
  jobId,
  contactId,
  certificationId,
  defaultTitle,
  defaultCompany,
  defaultKind = "COMPANY",
  label = "New research",
  variant = "primary",
  size = "lg",
}: {
  jobId?: string;
  contactId?: string;
  certificationId?: string;
  defaultTitle?: string;
  defaultCompany?: string;
  defaultKind?: ResearchKind;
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
    if (typeof payload.tags === "string") {
      payload.tags = payload.tags.split(",").map((t) => t.trim()).filter(Boolean);
    }
    if (jobId) payload.jobId = jobId;
    if (contactId) payload.contactId = contactId;
    if (certificationId) payload.certificationId = certificationId;

    try {
      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to save");
      setOpen(false);
      router.push(`/research/${json.research.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setBusy(false);
    }
  }

  const linkedFrom = jobId ? "this job" : contactId ? "this person" : certificationId ? "this certificate" : null;

  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>
        <BookOpenText size={size === "sm" ? 12 : 15} aria-hidden /> {label}
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        size="lg"
        icon={<BookOpenText size={15} aria-hidden />}
        title="Start a piece of research"
        subtitle="A title is all you need. The research itself goes in the notes."
      >
        <form onSubmit={submit} className="space-y-4 px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title (required)" name="title">
              <input
                id="title"
                name="title"
                required
                data-autofocus
                defaultValue={defaultTitle ?? ""}
                className={field}
                placeholder="Acme"
              />
            </Field>
            <Field label="Company" name="company" hint="Jobs and people at this company are suggested for linking.">
              <input
                id="company"
                name="company"
                defaultValue={defaultCompany ?? ""}
                className={field}
                placeholder="Acme"
              />
            </Field>
            <Field label="What it is" name="kind">
              <select id="kind" name="kind" defaultValue={defaultKind} className={field}>
                {KIND_ORDER.map((k) => (
                  <option key={k} value={k}>
                    {KIND_META[k].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Ready by" name="readyBy" hint="An interview, a fair, or the week roles open.">
              <input id="readyBy" name="readyBy" type="date" className={field} />
            </Field>
            <Field label="Why it matters" name="summary" className="sm:col-span-2">
              <input
                id="summary"
                name="summary"
                className={field}
                placeholder="Met them at the careers fair - early-careers roles open next week"
              />
            </Field>
            <Field label="Website" name="websiteUrl">
              <input id="websiteUrl" name="websiteUrl" className={field} placeholder="acme.com" />
            </Field>
            <Field label="Careers page" name="careersUrl">
              <input id="careersUrl" name="careersUrl" className={field} placeholder="acme.com/careers" />
            </Field>
            <Field label="LinkedIn" name="linkedinUrl">
              <input id="linkedinUrl" name="linkedinUrl" className={field} placeholder="linkedin.com/company/…" />
            </Field>
            <Field label="Tags" name="tags" hint="Comma separated.">
              <input id="tags" name="tags" className={field} placeholder="cyber, early-careers" />
            </Field>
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
              {linkedFrom ? `It will be linked to ${linkedFrom} straight away.` : "Jobs, people and certificates can be linked once it exists."}
            </p>
            <Button size="lg" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" size="lg" type="submit" disabled={busy}>
              {busy && <Loader2 size={14} className="animate-spin" aria-hidden />}
              Start research
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
