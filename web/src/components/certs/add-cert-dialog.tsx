"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2 } from "lucide-react";
import { PHASE_META, PHASE_ORDER, TRACK_META, TRACK_ORDER } from "@/lib/certs";
import { Button } from "../ui";
import { Modal } from "../modal";

const field =
  "h-9 w-full rounded-control border border-line bg-surface-2 px-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70";
const labelCls = "mb-1 block text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle";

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
 * Add a certificate by hand.
 *
 * For the one an employer named in an interview yesterday, when the plan in
 * content/certifications has not caught up. It is saved with `fromFile: false`,
 * so a re-seed leaves it entirely alone - and it is not demand-counted, because
 * it has no aliases and a zero would read as a verdict rather than as "never
 * scanned". Anything that turns out to matter belongs in the content files,
 * where it gets a proper entry and a real count.
 */
export function AddCertDialog() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const payload = Object.fromEntries(new FormData(e.currentTarget).entries());

    try {
      const res = await fetch("/api/certifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to save");
      setOpen(false);
      router.push(`/certifications/${json.certification.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="primary" size="lg" onClick={() => setOpen(true)}>
        <Plus size={14} aria-hidden /> Add a certificate
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add a certificate"
        subtitle="For one an employer has just named. The standing plan lives in the content files."
        busy={busy}
        size="lg"
      >
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" name="name" className="sm:col-span-2">
              <input id="name" name="name" required autoFocus className={field} placeholder="CompTIA CySA+" />
            </Field>

            <Field label="Provider" name="provider">
              <input id="provider" name="provider" className={field} placeholder="CompTIA" />
            </Field>

            <Field label="Exam code" name="code" hint="What an advert would write - CS0-003">
              <input id="code" name="code" className={field} placeholder="CS0-003" />
            </Field>

            <Field label="Track" name="track">
              <select id="track" name="track" defaultValue="CYBER" className={field}>
                {TRACK_ORDER.map((t) => (
                  <option key={t} value={t}>
                    {TRACK_META[t].label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="When" name="phase">
              <select id="phase" name="phase" defaultValue="LATER" className={field}>
                {PHASE_ORDER.map((p) => (
                  <option key={p} value={p}>
                    {PHASE_META[p].label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Price, pounds" name="costGbp" hint="0 if it is free. Leave blank if you have not checked.">
              <input id="costGbp" name="costGbp" type="number" min={0} className={field} placeholder="370" />
            </Field>

            <Field label="Link" name="url">
              <input id="url" name="url" className={field} placeholder="comptia.org/certifications/cysa" />
            </Field>

            <Field
              label="Why it is worth doing"
              name="whyHim"
              className="sm:col-span-2"
              hint="Who asked for it, and what it would answer on your CV."
            >
              <textarea id="whyHim" name="whyHim" rows={3} className="w-full rounded-control border border-line bg-surface-2 px-2.5 py-2 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70" />
            </Field>
          </div>

          {error && <p className="text-xs text-red-300">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : "Add it"}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
