"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpenText, Link2, Loader2, Search, X } from "lucide-react";
import type { ResearchKind, ResearchStatus } from "@prisma/client";
import { STATUS_META, KIND_META } from "@/lib/research";
import { cn } from "@/lib/utils";
import { ProgressLink } from "../navigation-progress";
import { Button, IconButton, Chip } from "../ui";
import { Modal } from "../modal";
import { AddResearchDialog } from "./add-research-dialog";
import type { LinkKind } from "./research-links";

export type LinkedResearchItem = {
  researchId: string;
  title: string;
  kind: ResearchKind;
  status: ResearchStatus;
  note: string | null;
};

type Hit = { id: string; title: string; company: string; kind: ResearchKind; status: ResearchStatus };

/**
 * The research behind a job, a person or a certificate - the other end of the
 * links made on a dossier, shown where they are working.
 *
 * Read from both ends for the same reason the network panel is: the night
 * before an interview they open the job, not the Research tab, and the dossier
 * has to be one press away from there.
 */
export function LinkedResearch({
  kind,
  targetId,
  company,
  defaultTitle,
  items,
}: {
  kind: LinkKind;
  targetId: string;
  company?: string;
  defaultTitle?: string;
  items: LinkedResearchItem[];
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(company ?? "");
  const [hits, setHits] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const router = useRouter();
  const linked = new Set(items.map((i) => i.researchId));

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/research?q=${encodeURIComponent(q)}`);
        const json = await res.json();
        if (!cancelled) setHits(json.research ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open]);

  async function link(researchId: string) {
    setBusyId(researchId);
    await fetch(`/api/research/${researchId}/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, targetId }),
    });
    setBusyId(null);
    setOpen(false);
    router.refresh();
  }

  async function unlink(researchId: string) {
    setBusyId(researchId);
    await fetch(
      `/api/research/${researchId}/links?kind=${kind}&targetId=${encodeURIComponent(targetId)}`,
      { method: "DELETE" },
    );
    setBusyId(null);
    router.refresh();
  }

  return (
    <div>
      {items.length === 0 ? (
        <p className="text-xs leading-relaxed text-fg-subtle">
          No research linked. Start one before an interview, or link the dossier you already have
          on this company.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((r) => {
            const s = STATUS_META[r.status];
            return (
              <li
                key={r.researchId}
                className="group flex items-start gap-2 rounded-control border border-line px-2.5 py-2 transition hover:border-line-2 hover:bg-surface-2"
              >
                <div className="min-w-0 flex-1">
                  <ProgressLink
                    href={`/research/${r.researchId}`}
                    className="block truncate text-sm text-fg-muted transition hover:text-fg"
                  >
                    {r.title}
                  </ProgressLink>
                  <p className="truncate text-2xs text-fg-faint">{KIND_META[r.kind].label}</p>
                  {r.note && <p className="mt-1 text-2xs leading-snug text-fg-subtle">{r.note}</p>}
                </div>
                <Chip className={s.chip}>
                  <span className={cn("h-1.5 w-1.5 rounded-full", s.dot)} aria-hidden />
                  {s.label}
                </Chip>
                <IconButton
                  label="Unlink this research"
                  size="sm"
                  variant="dangerGhost"
                  className="opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={() => unlink(r.researchId)}
                  disabled={busyId === r.researchId}
                >
                  {busyId === r.researchId ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-3 flex gap-2">
        <Button size="sm" className="flex-1" onClick={() => setOpen(true)}>
          <Link2 size={12} aria-hidden /> Link research
        </Button>
        <AddResearchDialog
          jobId={kind === "job" ? targetId : undefined}
          contactId={kind === "contact" ? targetId : undefined}
          certificationId={kind === "cert" ? targetId : undefined}
          defaultTitle={defaultTitle}
          defaultCompany={company}
          defaultKind={kind === "job" ? "INTERVIEW" : kind === "cert" ? "TOPIC" : "COMPANY"}
          label="New"
          variant="secondary"
          size="sm"
        />
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        icon={<BookOpenText size={15} aria-hidden />}
        title="Link research"
        subtitle="A dossier that already exists - on the company, an event or an interview."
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
              placeholder="Search your research"
              aria-label="Search research"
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
                Nothing matches. Close this and press New to start one.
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
                      <p className="truncate text-sm text-fg-muted">{h.title}</p>
                      <p className="truncate text-2xs text-fg-faint">
                        {KIND_META[h.kind].label}
                        {h.company && h.company !== h.title ? ` · ${h.company}` : ""}
                      </p>
                    </div>
                    <Chip className={STATUS_META[h.status].chip}>{STATUS_META[h.status].label}</Chip>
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
