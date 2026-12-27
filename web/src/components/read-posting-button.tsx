"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui";

/**
 * "Read the posting again" - the job page's button for `jobs:check-links --job
 * <id> --write` (/api/jobs/<id>/check-link). Sites change, and a page that
 * refused last week may open today.
 */
export function ReadPostingButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function run() {
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch(`/api/jobs/${jobId}/check-link`, { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not check the link.");
      setNote({ ok: j.read, text: j.note });
      if (j.read) router.refresh();
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <Button size="sm" onClick={() => void run()} disabled={busy}>
        {busy ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <RefreshCw size={12} aria-hidden />}
        {busy ? "Reading the posting..." : "Read the posting again"}
      </Button>
      {note && <p className={`mt-1 text-2xs ${note.ok ? "text-emerald-300" : "text-amber-300"}`}>{note.text}</p>}
    </div>
  );
}
