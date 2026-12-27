"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search, UserPlus, X, Link2 } from "lucide-react";
import type { ContactStage, ContactKind } from "@prisma/client";
import { STAGE_META, KIND_META, initials } from "@/lib/contacts";
import { ProgressLink } from "../navigation-progress";
import { Button, IconButton, Chip } from "../ui";
import { Modal } from "../modal";
import { AddContactDialog } from "./add-contact-dialog";
import { cn } from "@/lib/utils";

export type JobContact = {
  contactId: string;
  name: string;
  role: string | null;
  company: string;
  stage: ContactStage;
  kind: ContactKind;
  note: string | null;
};

type ContactHit = {
  id: string;
  name: string;
  role: string | null;
  company: string;
  stage: ContactStage;
  kind: ContactKind;
};

/**
 * The people behind this job, on the job page.
 *
 * The link is stored once and read from both ends: a job found through a
 * conversation should say so where they are writing the application, not only on
 * the person's card. It is also the honest answer to "how did you hear about
 * this role", which a form will ask them.
 */
export function JobContacts({
  jobId,
  company,
  contacts,
}: {
  jobId: string;
  company: string;
  contacts: JobContact[];
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ContactHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const router = useRouter();
  const linked = new Set(contacts.map((c) => c.contactId));

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/contacts?q=${encodeURIComponent(q)}`);
        const json = await res.json();
        if (!cancelled) setHits(json.contacts ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open]);

  async function link(contactId: string) {
    setBusyId(contactId);
    await fetch(`/api/contacts/${contactId}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId }),
    });
    setBusyId(null);
    setOpen(false);
    router.refresh();
  }

  async function unlink(contactId: string) {
    setBusyId(contactId);
    await fetch(`/api/contacts/${contactId}/jobs?jobId=${encodeURIComponent(jobId)}`, {
      method: "DELETE",
    });
    setBusyId(null);
    router.refresh();
  }

  return (
    <div>
      {contacts.length === 0 ? (
        <p className="text-xs leading-relaxed text-fg-subtle">
          Nobody linked. If somebody told you about this role, or works on the team, add them - it
          is the difference between an application and a referral.
        </p>
      ) : (
        <ul className="space-y-2">
          {contacts.map((c) => {
            const stage = STAGE_META[c.stage];
            return (
              <li
                key={c.contactId}
                className="group flex items-start gap-2.5 rounded-control border border-line px-2.5 py-2 transition hover:border-line-2 hover:bg-surface-2"
              >
                <span
                  aria-hidden
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/[0.06] text-2xs font-semibold text-fg-muted"
                >
                  {initials(c.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <ProgressLink
                    href={`/network/${c.contactId}`}
                    className="block truncate text-sm text-fg-muted transition hover:text-fg"
                  >
                    {c.name}
                  </ProgressLink>
                  <p className="truncate text-2xs text-fg-faint">
                    {c.role ?? KIND_META[c.kind].label}
                    {c.company && c.company !== company ? ` · ${c.company}` : ""}
                  </p>
                  {c.note && <p className="mt-1 text-2xs leading-snug text-fg-subtle">{c.note}</p>}
                </div>
                <Chip className={stage.chip}>
                  <span className={cn("h-1.5 w-1.5 rounded-full", stage.dot)} aria-hidden />
                  {stage.short}
                </Chip>
                <IconButton
                  label="Unlink this person"
                  size="sm"
                  variant="dangerGhost"
                  className="opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={() => unlink(c.contactId)}
                  disabled={busyId === c.contactId}
                >
                  {busyId === c.contactId ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <X size={12} />
                  )}
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-3 flex gap-2">
        <Button size="sm" className="flex-1" onClick={() => setOpen(true)}>
          <Link2 size={12} aria-hidden /> Link someone
        </Button>
        <AddContactDialog
          jobId={jobId}
          defaultCompany={company}
          label="New"
          variant="secondary"
          size="sm"
        />
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        icon={<UserPlus size={15} aria-hidden />}
        title="Link someone to this job"
        subtitle="Someone already in your network who is connected to this role."
      >
        <div className="space-y-3 px-5 py-4">
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint"
              aria-hidden
            />
            <input
              data-autofocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search your network"
              aria-label="Search contacts"
              className="h-9 w-full rounded-control border border-line bg-surface-2 pl-8 pr-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70"
            />
          </div>

          <div className="max-h-72 overflow-y-auto rounded-control border border-line">
            {loading && (
              <p className="flex items-center gap-2 px-3 py-3 text-xs text-fg-faint">
                <Loader2 size={12} className="animate-spin" /> Searching…
              </p>
            )}
            {!loading && hits.length === 0 && (
              <p className="px-3 py-3 text-xs text-fg-faint">
                Nobody in your network matches that. Close this and press New to add them.
              </p>
            )}
            {!loading &&
              hits.map((h) => {
                const already = linked.has(h.id);
                return (
                  <button
                    key={h.id}
                    onClick={() => !already && link(h.id)}
                    disabled={already || busyId === h.id}
                    className="flex w-full items-center gap-3 border-b border-line px-3 py-2 text-left transition last:border-0 hover:bg-white/5 disabled:opacity-40"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-fg-muted">{h.name}</p>
                      <p className="truncate text-2xs text-fg-faint">
                        {h.role ?? KIND_META[h.kind].label}
                        {h.company ? ` · ${h.company}` : ""}
                      </p>
                    </div>
                    <Chip className={STAGE_META[h.stage].chip}>{STAGE_META[h.stage].short}</Chip>
                    {already && <span className="text-2xs text-fg-faint">linked</span>}
                    {busyId === h.id && <Loader2 size={12} className="animate-spin" />}
                  </button>
                );
              })}
          </div>
        </div>
      </Modal>
    </div>
  );
}
