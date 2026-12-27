"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown, ArrowUp, CircleAlert, CircleCheck, Earth, Loader2, Plus, Save, Search, X,
} from "lucide-react";
import { Button, Panel } from "@/components/ui";
import { WORLD_COUNTRIES, countryName, searchCountries } from "@/lib/countries";
import { MAX_TARGETS, sidesLabel, type CountrySettings, type TargetCountry } from "@/lib/target-countries";
import { cn } from "@/lib/utils";

const INPUT =
  "h-9 w-full rounded-control border border-line bg-surface-2 pl-8 pr-3 text-sm text-fg placeholder:text-fg-faint focus:border-accent/60 focus:outline-none";

const same = (a: TargetCountry[], b: TargetCountry[]) =>
  a.length === b.length && a.every((t, i) => t.code === b[i].code && t.it === b[i].it && t.other === b[i].other);

/** A side toggle on a country's row. */
function SideToggle({ on, onClick, label, title }: { on: boolean; onClick: () => void; label: string; title: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      title={title}
      className={cn(
        "h-7 rounded-control px-2.5 text-2xs font-medium ring-1 ring-inset transition",
        on ? "bg-emerald-500/15 text-emerald-200 ring-emerald-400/40" : "text-fg-subtle ring-line hover:text-fg hover:ring-line-2",
      )}
    >
      {label}
    </button>
  );
}

const iconBtn =
  "grid h-7 w-7 place-items-center rounded-control text-fg-subtle transition hover:bg-white/5 hover:text-fg disabled:pointer-events-none disabled:opacity-30";

/**
 * Settings > Countries - the countries searched outside the home country, each
 * for IT work, Other work or both, in the order Jobs Abroad shows them.
 * See lib/target-countries.ts.
 */
export function CountrySettingsForm({
  initial,
  jobCounts,
  home,
}: {
  initial: CountrySettings;
  /** Jobs on Jobs Abroad per country (not archived), for the count on each row. */
  jobCounts: Record<string, number>;
  /** The home country, which is searched already. */
  home: string;
}) {
  const [saved, setSaved] = useState(initial);
  const [targets, setTargets] = useState(initial.targets);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const onList = useMemo(() => new Set(targets.map((t) => t.code)), [targets]);
  const results = useMemo(() => searchCountries(query, 8), [query]);
  const dirty = !saved.saved || !same(targets, saved.targets);
  const full = targets.length >= MAX_TARGETS;

  function add(code: string) {
    if (code === home || onList.has(code) || full) return;
    setTargets((t) => [...t, { code, it: true, other: false }]);
    setQuery("");
    setMsg(null);
  }

  function update(i: number, patch: Partial<TargetCountry>) {
    setTargets((list) =>
      list.map((t, j) => {
        if (j !== i) return t;
        const next = { ...t, ...patch };
        // A country is always searched for something - the last side cannot be switched off.
        return next.it || next.other ? next : t;
      }),
    );
    setMsg(null);
  }

  function move(i: number, by: -1 | 1) {
    setTargets((list) => {
      const j = i + by;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setMsg(null);
  }

  function remove(i: number) {
    setTargets((list) => list.filter((_, j) => j !== i));
    setMsg(null);
  }

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/settings/countries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targets }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save.");
      setSaved(j);
      setTargets(j.targets);
      setMsg({ ok: true, text: "Saved. Jobs Abroad shows these countries in this order, and the next search uses them." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Panel title="Add a country" icon={<Search size={13} className="text-accent" aria-hidden />}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const first = results.find((c) => c.code !== home && !onList.has(c.code));
            if (first) add(first.code);
          }}
        >
          <label className="relative block">
            <span className="sr-only">Search every country in the world</span>
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type a country - Philippines, Singapore, DE, UAE..."
              className={INPUT}
              autoComplete="off"
              disabled={full}
            />
          </label>
        </form>
        {full && <p className="mt-2 text-2xs text-amber-300">That is the most the list holds ({MAX_TARGETS}). Remove one to add another.</p>}
        {query.trim() && !full && (
          <ul className="mt-2 divide-y divide-line overflow-hidden rounded-control border border-line">
            {results.length === 0 && <li className="px-3 py-2 text-xs text-fg-faint">No country matches that.</li>}
            {results.map((c) => {
              const isHome = c.code === home;
              const added = onList.has(c.code);
              return (
                <li key={c.code} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span className="min-w-0 truncate text-sm text-fg">
                    {c.name} <span className="ml-1 text-2xs text-fg-faint">{c.code}</span>
                  </span>
                  {isHome ? (
                    <span className="text-2xs text-fg-faint">Your home country - on the main board</span>
                  ) : added ? (
                    <span className="text-2xs text-fg-faint">On your list</span>
                  ) : (
                    <Button size="sm" onClick={() => add(c.code)}>
                      <Plus size={12} aria-hidden /> Add
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2 text-2xs leading-relaxed text-fg-faint">
          All {WORLD_COUNTRIES.length} countries and territories are here - search by name, another common name (UAE,
          Holland) or the two-letter code. Press Enter to add the first match.
        </p>
      </Panel>

      <Panel
        title={`Your countries (${targets.length})`}
        icon={<Earth size={13} className="text-accent" aria-hidden />}
        action={
          <Button variant="primary" onClick={() => void save()} disabled={busy || !dirty}>
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />} Save
          </Button>
        }
      >
        {!saved.saved && targets.length > 0 && (
          <p className="mb-3 rounded-control bg-amber-500/10 px-3 py-2 text-xs text-amber-200 ring-1 ring-inset ring-amber-400/30">
            Not saved yet. This list comes from the countries your Jobs Abroad jobs are already in - change it if you like,
            then save to keep it.
          </p>
        )}
        {targets.length === 0 ? (
          <p className="rounded-panel border border-dashed border-line px-4 py-6 text-center text-xs text-fg-faint">
            No countries yet. Add the ones you would move to for work - each gets its own table and filter on Jobs Abroad.
          </p>
        ) : (
          <ol className="divide-y divide-line">
            {targets.map((t, i) => {
              const n = jobCounts[t.code] ?? 0;
              return (
                <li key={t.code} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                  <span className="w-5 shrink-0 text-right text-2xs tabular-nums text-fg-faint">{i + 1}</span>
                  <span className="min-w-[10rem] flex-1">
                    <span className="block text-sm text-fg">
                      {countryName(t.code)} <span className="ml-1 text-2xs text-fg-faint">{t.code}</span>
                    </span>
                    <span className="block text-2xs text-fg-faint">
                      {sidesLabel(t)} ·{" "}
                      {n > 0 ? (
                        <a href={`/abroad?country=${t.code}&status=all&days=0`} className="text-accent-soft hover:underline">
                          {n} {n === 1 ? "job" : "jobs"} on the board
                        </a>
                      ) : (
                        "no jobs yet"
                      )}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <SideToggle
                      on={t.it}
                      onClick={() => update(i, { it: !t.it })}
                      label="IT"
                      title="Search for IT work here"
                    />
                    <SideToggle
                      on={t.other}
                      onClick={() => update(i, { other: !t.other })}
                      label="Other jobs"
                      title="Search for Other work here - warehouse, production, trades"
                    />
                  </span>
                  <span className="flex items-center">
                    <button type="button" className={iconBtn} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${countryName(t.code)} up`}>
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      className={iconBtn}
                      onClick={() => move(i, 1)}
                      disabled={i === targets.length - 1}
                      aria-label={`Move ${countryName(t.code)} down`}
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      type="button"
                      className={cn(iconBtn, "hover:text-red-300")}
                      onClick={() => remove(i)}
                      aria-label={`Remove ${countryName(t.code)}`}
                    >
                      <X size={14} />
                    </button>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {msg && (
          <p className={`mt-3 flex items-start gap-1.5 text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>
            {msg.ok ? <CircleCheck size={13} className="mt-px shrink-0" aria-hidden /> : <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />}
            {msg.text}
          </p>
        )}
      </Panel>
    </div>
  );
}
