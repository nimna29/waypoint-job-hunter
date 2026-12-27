"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Briefcase, Loader2, MapPin, Save } from "lucide-react";
import { Button, Panel } from "@/components/ui";
import type { Home } from "@/lib/home";
import { Note, WhereFields, WorkFields, draftProblem, saveSearch, savedMessage, toDraft, type SearchDraft } from "./search-fields";

/** Settings > Where you search, and the same step in Setup - see lib/home.ts. */
export function SearchSettingsForm({ initial }: { initial: Home }) {
  const router = useRouter();
  const [saved, setSaved] = useState({ draft: toDraft(initial), ever: initial.saved });
  const [draft, setDraft] = useState<SearchDraft>(saved.draft);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const problem = draftProblem(draft);
  const dirty = !saved.ever || JSON.stringify(draft) !== JSON.stringify(saved.draft);
  const change = (patch: Partial<SearchDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setMsg(null);
  };

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const { home, moved } = await saveSearch(draft);
      const next = toDraft(home);
      setSaved({ draft: next, ever: true });
      setDraft(next);
      setMsg({ ok: true, text: savedMessage(moved, home.country) });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !problem) void save();
      }}
    >
      <Panel title="Where" icon={<MapPin size={13} className="text-accent" aria-hidden />}>
        <WhereFields draft={draft} onChange={change} />
      </Panel>
      <Panel title="What to look for" icon={<Briefcase size={13} className="text-accent" aria-hidden />}>
        <WorkFields draft={draft} onChange={change} />
      </Panel>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" size="lg" disabled={busy || !dirty || !!problem}>
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />} Save
        </Button>
        {problem ? <Note ok={false}>{problem}</Note> : msg ? <Note ok={msg.ok}>{msg.text}</Note> : null}
      </div>
    </form>
  );
}
