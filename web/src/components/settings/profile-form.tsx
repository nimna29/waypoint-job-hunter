"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Loader2, Save, UserRound } from "lucide-react";
import { Button, Panel } from "@/components/ui";
import { documentName, type Profile } from "@/lib/profile";

const INPUT =
  "h-8 w-full rounded-control border border-line bg-surface-2 px-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-accent/60 focus:outline-none";

/** Settings > Profile: the name and headline - see lib/profile.ts. */
export function ProfileForm({ initial }: { initial: Profile }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [headline, setHeadline] = useState(initial.headline);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = name.trim() !== saved.name || headline.trim() !== saved.headline;

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/settings/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, headline }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save.");
      setSaved(j);
      setName(j.name);
      setHeadline(j.headline);
      setMsg({ ok: true, text: "Saved." });
      window.dispatchEvent(new Event("jh-profile-changed"));
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="You" icon={<UserRound size={13} className="text-accent" aria-hidden />}>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty) save();
        }}
      >
        <label className="space-y-1 text-xs text-fg-muted">
          <span>Your name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Jane Smith"
            maxLength={120}
            className={INPUT}
          />
        </label>
        <label className="space-y-1 text-xs text-fg-muted">
          <span>Headline</span>
          <input
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            placeholder="e.g. Junior software developer"
            maxLength={160}
            className={INPUT}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" variant="primary" disabled={busy || !dirty}>
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />} Save
          </Button>
          <span className="text-2xs text-fg-subtle">
            Files are named like <code className="text-fg-muted">{documentName(name, "CV", "Acme Ltd")}</code>
          </span>
        </div>
      </form>
      {msg && (
        <p className={`mt-2 flex items-start gap-1.5 text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>
          {msg.ok ? (
            <CircleCheck size={13} className="mt-px shrink-0" aria-hidden />
          ) : (
            <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />
          )}
          {msg.text}
        </p>
      )}
    </Panel>
  );
}
