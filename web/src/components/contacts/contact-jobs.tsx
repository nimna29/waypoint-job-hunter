"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2, Plus, Search, X } from "lucide-react";
import { ProgressLink } from "../navigation-progress";
import { Button, IconButton, FitScore } from "../ui";
import { Modal } from "../modal";

export type LinkedJob = {
  jobId: string;
  note: string | null;
  title: string;
  company: string;
  fitScore: number | null;
};

type JobHit = {
  id: string;
  title: string;
  company: string;
  location: string;
  fitScore: number | null;
};

/**
 * The jobs that came out of this conversation.
 *
 * Their words: *"if I get a job from them I can link it into my notes as well."*
 * That link is the only thing that ever proves outreach worked, so it is one
 * button on the person and one line back on the job, and the optional note on
 * the link is there for the sentence they will need later - "she told me it was
 * about to be posted" is the answer to "how did you hear about the role".
 */
export function ContactJobs({
  contactId,
  jobs,
}: {
  contactId: string;
  jobs: LinkedJob[];
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<JobHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const router = useRouter();
  const seen = useRef(new Set(jobs.map((j) => j.jobId)));

  // Re-read on every render rather than once: a link added in this dialog must
  // disappear from the results without a reload.
  seen.current = new Set(jobs.map((j) => j.jobId));

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/jobs?q=${encodeURIComponent(q)}`);
        const json = await res.json();
        if (!cancelled) setHits(json.jobs ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open]);

  async function link(jobId: string) {
    setBusyId(jobId);
    await fetch(`/api/contacts/${contactId}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId, note: note.trim() || null }),
    });
    setBusyId(null);
    setNote("");
    setOpen(false);
    router.refresh();
  }

  async function unlink(jobId: string) {
    setBusyId(jobId);
    await fetch(`/api/contacts/${contactId}/jobs?jobId=${encodeURIComponent(jobId)}`, {
      method: "DELETE",
    });
    setBusyId(null);
    router.refresh();
  }

  return (
    <div>
      {jobs.length === 0 ? (
        <p className="text-xs leading-relaxed text-fg-subtle">
          No job linked yet. Link one when a role comes out of this conversation - or when you are
          messaging them about a posting that is already on the board.
        </p>
      ) : (
        <ul className="space-y-2">
          {jobs.map((j) => (
            <li
              key={j.jobId}
              className="group flex items-start gap-2 rounded-control border border-line px-2.5 py-2 transition hover:border-line-2 hover:bg-surface-2"
            >
              <div className="min-w-0 flex-1">
                <ProgressLink
                  href={`/jobs/${j.jobId}`}
                  className="block truncate text-sm text-fg-muted transition hover:text-fg"
                  title={`${j.title} - ${j.company}`}
                >
                  {j.title}
                </ProgressLink>
                <p className="truncate text-2xs text-fg-faint">{j.company}</p>
                {j.note && <p className="mt-1 text-2xs leading-snug text-fg-subtle">{j.note}</p>}
              </div>
              {j.fitScore != null && <FitScore score={j.fitScore} />}
              <IconButton
                label="Unlink this job"
                size="sm"
                variant="dangerGhost"
                className="opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => unlink(j.jobId)}
                disabled={busyId === j.jobId}
              >
                {busyId === j.jobId ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      <Button size="sm" className="mt-3 w-full" onClick={() => setOpen(true)}>
        <Plus size={12} aria-hidden /> Link a job
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        icon={<Link2 size={15} aria-hidden />}
        title="Link a job to this person"
        subtitle="A role they mentioned, referred you for, or work on themselves."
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
              placeholder="Search the board by title or company"
              aria-label="Search jobs"
              className="h-9 w-full rounded-control border border-line bg-surface-2 pl-8 pr-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70"
            />
          </div>

          <div>
            <label htmlFor="linkNote" className="mb-1 block text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle">
              Why they are linked (optional)
            </label>
            <input
              id="linkNote"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="They told me this was about to be posted"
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
              <p className="px-3 py-3 text-xs text-fg-faint">Nothing on the board matches that.</p>
            )}
            {!loading &&
              hits.map((h) => {
                const already = seen.current.has(h.id);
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
                        {h.company}
                        {h.location ? ` · ${h.location}` : ""}
                      </p>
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
