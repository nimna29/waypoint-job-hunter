"use client";

import { useState } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { Button } from "@/components/ui";
import { WORLD_COUNTRIES } from "@/lib/countries";
import { coverageFor } from "@/lib/harvest-plan";
import { MAX_TITLES, SUGGESTED_IT, SUGGESTED_OTHER, countryText, kmToMiles, milesToKm, usesMiles, type HomeSettings } from "@/lib/home";
import { cn } from "@/lib/utils";

/**
 * The fields of Settings > Where you search, shared by that page, the Setup step and
 * the first-run screen (/welcome), so the three can never ask different things.
 */

export const INPUT =
  "h-9 w-full rounded-control border border-line bg-surface-2 px-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-accent/60 focus:outline-none";
const AREA =
  "w-full resize-y rounded-control border border-line bg-surface-2 p-2.5 text-sm leading-relaxed text-fg placeholder:text-fg-faint focus:border-accent/60 focus:outline-none";

/** What is on screen: lists as text, so typing a comma or a new line is never fought over. */
export type SearchDraft = Omit<HomeSettings, "areaPlaces" | "itTitles" | "otherTitles" | "distanceKm"> & {
  places: string;
  it: string;
  other: string;
  distance: string;
};

export function toDraft(h: HomeSettings): SearchDraft {
  const { areaPlaces, itTitles, otherTitles, distanceKm, ...rest } = h;
  return {
    ...rest,
    places: areaPlaces.join(", "),
    it: itTitles.join("\n"),
    other: otherTitles.join("\n"),
    distance: String(usesMiles(h.country) ? kmToMiles(distanceKm) : distanceKm),
  };
}

const split = (s: string, by: RegExp) => s.split(by).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
export const titlesOf = (s: string) => split(s, /[\n,;]+/);

export function fromDraft(d: SearchDraft): HomeSettings {
  const { places, it, other, distance, ...rest } = d;
  const n = Number(distance);
  const km = !Number.isFinite(n) || n <= 0 ? 40 : usesMiles(d.country) ? milesToKm(n) : Math.round(n);
  return {
    ...rest,
    areaPlaces: split(places, /[\n,;]+/),
    itTitles: titlesOf(it),
    otherTitles: titlesOf(other),
    distanceKm: Math.min(200, Math.max(1, km)),
  };
}

/** What stops this being saved, in words, or null. */
export function draftProblem(d: SearchDraft): string | null {
  for (const [side, list] of [["career", titlesOf(d.it)], ["Other jobs", titlesOf(d.other)]] as const) {
    if (list.length > MAX_TITLES) return `At most ${MAX_TITLES} job titles on a list - the ${side} one has ${list.length}.`;
    const long = list.find((t) => t.length > 60);
    if (long) return `"${long.slice(0, 40)}..." is too long for a job title.`;
  }
  return null;
}

export async function saveSearch(d: SearchDraft): Promise<{ home: HomeSettings; moved: number }> {
  const r = await fetch("/api/settings/search", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(fromDraft(d)),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Could not save.");
  return j;
}

export function Note({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <p role={ok ? "status" : "alert"} className={cn("flex items-start gap-1.5 text-xs", ok ? "text-emerald-300" : "text-red-300")}>
      {ok ? <CircleCheck size={13} className="mt-px shrink-0" aria-hidden /> : <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />}
      <span>{children}</span>
    </p>
  );
}

function Field({ label, hint, className, children }: { label: string; hint?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label className="block">
        <span className="mb-1 block text-sm text-fg">{label}</span>
        {children}
      </label>
      {hint && <p className="mt-1 text-2xs leading-relaxed text-fg-subtle">{hint}</p>}
    </div>
  );
}

type FieldsProps = { draft: SearchDraft; onChange: (patch: Partial<SearchDraft>) => void };

export function WhereFields({ draft: d, onChange }: FieldsProps) {
  const cover = coverageFor(d.country);
  const miles = usesMiles(d.country);

  function setCountry(country: string) {
    // The number keeps its distance when the unit changes with the country.
    const n = Number(d.distance);
    const was = usesMiles(d.country);
    const now = usesMiles(country);
    const distance = was === now || !Number.isFinite(n) || n <= 0 ? d.distance : String(now ? kmToMiles(n) : milesToKm(n));
    // An area belongs to its country, so a new country starts without one.
    onChange({ country, distance, ...(country === d.country ? {} : { area: "", places: "", town: "" }) });
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Country" className="sm:col-span-2" hint={<span className={cover.automatic ? undefined : "text-amber-300"}>{cover.text}</span>}>
        <select value={d.country} onChange={(e) => setCountry(e.target.value)} className={INPUT}>
          {WORLD_COUNTRIES.map(([c, n]) => (
            <option key={c} value={c}>
              {n}
            </option>
          ))}
        </select>
      </Field>
      <Field
        label="Your area (optional)"
        hint="A region, state, county or big city. Its jobs get their own table at the top of the board, and are searched first."
      >
        <input
          value={d.area}
          onChange={(e) => onChange({ area: e.target.value })}
          maxLength={60}
          placeholder={d.country === "GB" ? "e.g. Yorkshire" : d.country === "US" ? "e.g. Texas" : "e.g. your region or city"}
          className={INPUT}
          autoComplete="off"
        />
      </Field>
      <Field
        label="Other names for it"
        hint="Towns in it, or a short form adverts use, separated by commas. An advert that names one goes in your area's table."
      >
        <input
          value={d.places}
          onChange={(e) => onChange({ places: e.target.value })}
          placeholder={d.country === "GB" ? "e.g. Leeds, Sheffield, York" : d.country === "US" ? "e.g. TX, Austin, Dallas" : "e.g. town, town"}
          className={INPUT}
          autoComplete="off"
        />
      </Field>
      <Field label="Your town (optional)" hint="Where you travel from. Work that has to be done on site is searched around it.">
        <input
          value={d.town}
          onChange={(e) => onChange({ town: e.target.value })}
          maxLength={60}
          placeholder={d.country === "GB" ? "e.g. Leeds" : d.country === "US" ? "e.g. Austin" : "e.g. your nearest town"}
          className={INPUT}
          autoComplete="off"
        />
      </Field>
      <Field label={`How far you would travel (${miles ? "miles" : "km"})`} hint="From your town. Used by the job boards that can search around a place.">
        <input
          type="number"
          min={1}
          max={miles ? 124 : 200}
          value={d.distance}
          onChange={(e) => onChange({ distance: e.target.value })}
          className={cn(INPUT, "max-w-32")}
        />
      </Field>
    </div>
  );
}

function Titles({
  label, hint, value, examples, onChange,
}: {
  label: string;
  hint: string;
  value: string;
  examples: string[];
  onChange: (v: string) => void;
}) {
  const n = titlesOf(value).length;
  return (
    <div>
      <Field label={label} hint={hint}>
        <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={6} placeholder="One job title per line" className={AREA} spellCheck={false} />
      </Field>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-2xs text-fg-subtle">
        <span className={n > MAX_TITLES ? "text-red-300" : undefined}>
          {n} of {MAX_TITLES}
        </span>
        {n === 0 && (
          <Button size="sm" onClick={() => onChange(examples.join("\n"))}>
            Start from examples
          </Button>
        )}
      </div>
    </div>
  );
}

const BOX = "mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]";

export function WorkFields({ draft: d, onChange }: FieldsProps) {
  const check = (key: "partTime" | "sponsorship", label: string, blurb: string) => (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input type="checkbox" checked={d[key]} onChange={(e) => onChange({ [key]: e.target.checked })} className={BOX} />
      <span>
        <span className="block text-sm text-fg">{label}</span>
        <span className="block text-2xs leading-relaxed text-fg-subtle">{blurb}</span>
      </span>
    </label>
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Titles
          label="Jobs in your career (the IT side)"
          hint="As adverts write them. This side is built around software, data, security and IT support work."
          value={d.it}
          examples={SUGGESTED_IT}
          onChange={(it) => onChange({ it })}
        />
        <Titles
          label="Other jobs you would take (optional)"
          hint="Work outside your career, on its own side of the board - warehouse, retail, kitchen, cleaning, production."
          value={d.other}
          examples={SUGGESTED_OTHER}
          onChange={(other) => onChange({ other })}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm text-fg">Level</legend>
        {(
          [
            ["entry", "Entry level and junior", "Leaves out titles that say senior, lead, manager and the like."],
            ["any", "Any level", "Keeps every title that matches, senior ones included."],
          ] as const
        ).map(([v, label, blurb]) => (
          <label key={v} className="flex cursor-pointer items-start gap-2.5">
            <input type="radio" name="level" checked={d.level === v} onChange={() => onChange({ level: v })} className={BOX} />
            <span>
              <span className="block text-sm text-fg">{label}</span>
              <span className="block text-2xs leading-relaxed text-fg-subtle">{blurb}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm text-fg">Also look for</legend>
        {check("partTime", "Part-time jobs", "An extra pass over your first six career titles for part-time adverts.")}
        {check("sponsorship", "Visa sponsorship", "An extra pass for adverts that mention it, over the same titles.")}
      </fieldset>
    </div>
  );
}

export const savedMessage = (moved: number, country: string) =>
  moved
    ? `Saved. ${moved} ${moved === 1 ? "job" : "jobs"} moved to the table ${moved === 1 ? "it belongs" : "they belong"} in now.`
    : `Saved. The next search looks in ${countryText(country)} for these.`;
