"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2, Plus, Search, X, Sparkles } from "lucide-react";
import { ProgressLink } from "../navigation-progress";
import { Button, IconButton, FitScore } from "../ui";
import { Modal } from "../modal";

export type LinkKind = "job" | "contact" | "cert";

/** One linked record, already shaped for display by the server page. */
export type LinkedItem = {
  id: string;
  primary: string;
  secondary: string;
  note: string | null;
  fitScore?: number | null;
};

type Hit = { id: string; primary: string; secondary: string; fitScore?: number | null };

const COPY: Record<
  LinkKind,
  { href: string; noun: string; empty: string; search: string; api: string; notePlaceholder: string }
> = {
  job: {
    href: "/jobs",
    noun: "job",
    empty: "No job linked. Link every role here you mean to apply for - some employers are happy for a graduate to apply to all of them.",
    search: "Search the board by title or company",
    api: "/api/jobs",
    notePlaceholder: "The role she named at the fair",
  },
  contact: {
    href: "/network",
    noun: "person",
    empty: "Nobody linked. Add the people you have met or mean to speak to there, from the Network tab.",
    search: "Search your network",
    api: "/api/contacts",
    notePlaceholder: "Met at the careers fair, 30 September",
  },
  cert: {
    href: "/certifications",
    noun: "certificate",
    empty: "No certificate linked. Link the ones their adverts or their people point at.",
    search: "Search the certification plan",
    api: "/api/certifications",
    notePlaceholder: "Named in three of their graduate adverts",
  },
};

/** The three search APIs answer in their own shapes; this is the one place that knows them. */
function toHits(kind: LinkKind, json: Record<string, unknown>): Hit[] {
  if (kind === "job") {
    const rows = (json.jobs ?? []) as { id: string; title: string; company: string; location: string; fitScore: number | null }[];
    return rows.map((j) => ({
      id: j.id,
      primary: j.title,
      secondary: [j.company, j.location].filter(Boolean).join(" · "),
      fitScore: j.fitScore,
    }));
  }
  if (kind === "contact") {
    const rows = (json.contacts ?? []) as { id: string; name: string; role: string | null; company: string }[];
    return rows.map((c) => ({
      id: c.id,
      primary: c.name,
      secondary: [c.role, c.company].filter(Boolean).join(" · "),
    }));
  }
  const rows = (json.certifications ?? []) as { id: string; name: string; code: string | null; provider: string }[];
  return rows.map((c) => ({
    id: c.id,
    primary: c.name,
    secondary: [c.code, c.provider].filter(Boolean).join(" · "),
  }));
}

/**
 * The jobs, people or certificates joined to one dossier.
 *
 * `suggestions` are records the server found at the same company that are not
 * linked yet - one press each. That is the whole reason a dossier carries a
 * company name: the Acme roles imported by a search should not have to
 * be found again by hand.
 */
export function ResearchLinks({
  researchId,
  kind,
  items,
  suggestions = [],
}: {
  researchId: string;
  kind: LinkKind;
  items: LinkedItem[];
  suggestions?: Hit[];
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const router = useRouter();
  const c = COPY[kind];
  const linked = new Set(items.map((i) => i.id));

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${c.api}?q=${encodeURIComponent(q)}`);
        const json = await res.json();
        if (!cancelled) setHits(toHits(kind, json));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open, kind, c.api]);

  async function link(targetId: string, withNote = true) {
    setBusyId(targetId);
    await fetch(`/api/research/${researchId}/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, targetId, note: withNote ? note.trim() || null : null }),
    });
    setBusyId(null);
    setNote("");
    setOpen(false);
    router.refresh();
  }

  async function unlink(targetId: string) {
    setBusyId(targetId);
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
        <p className="text-xs leading-relaxed text-fg-subtle">{c.empty}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((i) => (
            <li
              key={i.id}
              className="group flex items-start gap-2 rounded-control border border-line px-2.5 py-2 transition hover:border-line-2 hover:bg-surface-2"
            >
              <div className="min-w-0 flex-1">
                <ProgressLink
                  href={`${c.href}/${i.id}`}
                  className="block truncate text-sm text-fg-muted transition hover:text-fg"
                  title={i.primary}
                >
                  {i.primary}
                </ProgressLink>
                {i.secondary && <p className="truncate text-2xs text-fg-faint">{i.secondary}</p>}
                {i.note && <p className="mt-1 text-2xs leading-snug text-fg-subtle">{i.note}</p>}
              </div>
              {i.fitScore != null && <FitScore score={i.fitScore} />}
              <IconButton
                label={`Unlink this ${c.noun}`}
                size="sm"
                variant="dangerGhost"
                className="opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => unlink(i.id)}
                disabled={busyId === i.id}
              >
                {busyId === i.id ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      {suggestions.length > 0 && (
        <div className="mt-3 space-y-1 border-t border-line pt-3">
          <p className="flex items-center gap-1.5 text-2xs uppercase tracking-wide text-fg-faint">
            <Sparkles size={10} aria-hidden /> Same company, not linked
          </p>
          {suggestions.slice(0, 8).map((s) => (
            <button
              key={s.id}
              onClick={() => link(s.id, false)}
              disabled={busyId === s.id}
              className="flex w-full items-center gap-2 rounded-control px-2 py-1.5 text-left transition hover:bg-white/[0.04] disabled:opacity-50"
              title={`Link ${s.primary}`}
            >
              <Plus size={11} className="shrink-0 text-fg-faint" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-fg-muted">{s.primary}</span>
                {s.secondary && <span className="block truncate text-2xs text-fg-faint">{s.secondary}</span>}
              </span>
              {s.fitScore != null && <FitScore score={s.fitScore} />}
              {busyId === s.id && <Loader2 size={11} className="animate-spin" />}
            </button>
          ))}
          {suggestions.length > 8 && (
            <p className="px-2 text-2xs text-fg-faint">and {suggestions.length - 8} more - search to find them</p>
          )}
        </div>
      )}

      <Button size="sm" className="mt-3 w-full" onClick={() => setOpen(true)}>
        <Plus size={12} aria-hidden /> Link a {c.noun}
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        icon={<Link2 size={15} aria-hidden />}
        title={`Link a ${c.noun} to this research`}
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
              placeholder={c.search}
              aria-label={c.search}
              className="h-9 w-full rounded-control border border-line bg-surface-2 pl-8 pr-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70"
            />
          </div>

          <div>
            <label
              htmlFor={`linkNote-${kind}`}
              className="mb-1 block text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle"
            >
              Why it is linked (optional)
            </label>
            <input
              id={`linkNote-${kind}`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={c.notePlaceholder}
              className="h-9 w-full rounded-control border border-line bg-surface-2 px-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70"
            />
          </div>

          <div className="max-h-72 overflow-y-auto rounded-control border border-line">
            {loading && (
              <p className="flex items-center gap-2 px-3 py-3 text-xs text-fg-faint">
                <Loader2 size={12} className="animate-spin" /> Searching…
              </p>
            )}
            {!loading && hits.length === 0 && (
              <p className="px-3 py-3 text-xs text-fg-faint">Nothing matches that.</p>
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
                      <p className="truncate text-sm text-fg-muted">{h.primary}</p>
                      {h.secondary && <p className="truncate text-2xs text-fg-faint">{h.secondary}</p>}
                    </div>
                    {h.fitScore != null && <FitScore score={h.fitScore} />}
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
