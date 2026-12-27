"use client";

import { useState } from "react";
import { CircleAlert, CircleCheck, Loader2, Save, ShieldBan } from "lucide-react";
import { Button, Panel } from "@/components/ui";
import { LIMIT_META, type HardLimits } from "@/lib/limits";

const INPUT =
  "h-8 w-24 rounded-control border border-line bg-surface-2 px-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-accent/60 focus:outline-none";

/** Settings > Profile: the jobs the importer refuses - see lib/limits.ts. */
export function LimitsForm({ initial }: { initial: HardLimits }) {
  const [saved, setSaved] = useState(initial);
  const [noClearance, setNoClearance] = useState(initial.noClearance);
  const [noDrivingLicence, setNoDrivingLicence] = useState(initial.noDrivingLicence);
  const [minFit, setMinFit] = useState(initial.internationalMinFit == null ? "" : String(initial.internationalMinFit));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const fit = minFit.trim() === "" ? null : Number(minFit);
  const fitBad = fit !== null && (!Number.isFinite(fit) || fit < 0 || fit > 10);
  const dirty =
    noClearance !== saved.noClearance || noDrivingLicence !== saved.noDrivingLicence || fit !== saved.internationalMinFit;

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/settings/limits", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noClearance, noDrivingLicence, internationalMinFit: fit }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save.");
      setSaved(j);
      setMsg({ ok: true, text: "Saved. The next import uses these." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  const box = (checked: boolean, set: (v: boolean) => void, key: "noClearance" | "noDrivingLicence") => (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => set(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
      />
      <span>
        <span className="block text-sm text-fg">{LIMIT_META[key].label}</span>
        <span className="block text-2xs leading-relaxed text-fg-subtle">{LIMIT_META[key].blurb}</span>
      </span>
    </label>
  );

  return (
    <Panel title="Jobs you cannot take" icon={<ShieldBan size={13} className="text-accent" aria-hidden />}>
      <p className="mb-3 text-xs leading-relaxed text-fg-subtle">
        Hard limits: a job that breaks one is refused when a search is imported, by Claude Code, an agent or the
        app, so it never reaches your board. Anything softer - a preference, a stretch - belongs in{" "}
        <a href="/settings/setup" className="text-accent-soft hover:underline">What you can apply for</a> instead,
        where the scoring reads it.
      </p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && !fitBad) save();
        }}
      >
        {box(noClearance, setNoClearance, "noClearance")}
        {box(noDrivingLicence, setNoDrivingLicence, "noDrivingLicence")}
        <label className="block">
          <span className="block text-sm text-fg">{LIMIT_META.internationalMinFit.label}</span>
          <span className="block text-2xs leading-relaxed text-fg-subtle">{LIMIT_META.internationalMinFit.blurb}</span>
          <input
            value={minFit}
            onChange={(e) => setMinFit(e.target.value)}
            inputMode="decimal"
            placeholder="any"
            className={`${INPUT} mt-1.5`}
            aria-invalid={fitBad}
          />
          {fitBad && <span className="ml-2 text-2xs text-red-300">A score from 0 to 10, or blank.</span>}
        </label>
        <Button type="submit" variant="primary" disabled={busy || !dirty || fitBad}>
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />} Save
        </Button>
      </form>
      {msg && (
        <p className={`mt-2 flex items-start gap-1.5 text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>
          {msg.ok ? <CircleCheck size={13} className="mt-px shrink-0" aria-hidden /> : <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />}
          {msg.text}
        </p>
      )}
    </Panel>
  );
}
