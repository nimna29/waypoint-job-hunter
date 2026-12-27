"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Loader2, Wand2 } from "lucide-react";
import type { JobTrack } from "@prisma/client";
import { CATEGORY_META, EMPLOYMENT_META, STATUS_ORDER, STATUS_META } from "@/lib/constants";
import { ALL_TRACKS, TRACK_META, TRACK_CATEGORIES } from "@/lib/track";
import { WORLD_COUNTRIES, countryName } from "@/lib/countries";
import { Button } from "./ui";
import { Modal } from "./modal";

const field =
  "h-9 w-full rounded-control border border-line bg-surface-2 px-2.5 text-base text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70";
const labelCls =
  "mb-1 block text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle";

/** A labelled field. `htmlFor` matters: clicking the label must focus the input. */
function Field({
  label,
  name,
  hint,
  className,
  children,
}: {
  label: string;
  name: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={name} className={labelCls}>
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-2xs text-fg-faint">{hint}</p>}
    </div>
  );
}

/**
 * Manual entry for jobs the user found themselves.
 * Deliberately minimal: only the title is required; everything else is optional
 * and can be filled in on the detail page later.
 */
export function AddJobDialog({
  track = "IT",
  countries = [],
  defaultCountry,
  home = "GB",
  locationExample = "",
}: {
  track?: JobTrack;
  /** The home country (Settings > Where you search), and a place in it for the empty Location box. */
  home?: string;
  locationExample?: string;
  /** The user's countries (Settings > Countries), offered first. */
  countries?: string[];
  /** The country a Jobs Abroad job starts on - the board's country filter, else the first on the list. */
  defaultCountry?: string;
}) {
  const [open, setOpen] = useState(false);
  /* Opens on the side the dashboard is showing; changeable, because they may be
     looking at the IT board when they paste a warehouse job. */
  const [side, setSide] = useState<JobTrack>(track);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<{ ok: boolean; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  /**
   * "Fill from the link" - the app's own `npm run enrich` (/api/jobs/enrich).
   * Fills only the fields that are still empty, so nothing typed is lost.
   */
  async function readLink() {
    const form = formRef.current;
    const input = form?.elements.namedItem("applyUrl") as HTMLInputElement | null;
    const url = input?.value.trim();
    if (!form || !url) {
      setReadNote({ ok: false, text: "Paste the link to the job post first." });
      return;
    }
    setReading(true);
    setReadNote(null);
    try {
      const res = await fetch("/api/jobs/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "The page could not be read.");
      const filled: string[] = [];
      const put = (name: string, value: string | null | undefined, label: string) => {
        const el = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;
        if (!el || !value) return;
        const empty = el instanceof HTMLSelectElement ? el.value === "UNKNOWN" || el.value === "FULL_TIME" : !el.value.trim();
        if (!empty) return;
        el.value = value;
        filled.push(label);
      };
      put("title", j.title, "title");
      put("company", j.company, "company");
      put("location", j.location, "location");
      put("salaryRaw", j.salaryRaw, "salary");
      put("postedAt", j.postedAt, "posted date");
      put("closingAt", j.closingAt, "closing date");
      put("employmentType", j.employmentType, "type");
      put("description", j.description, "description");
      if (j.applyUrl && input && j.applyUrl !== url) input.value = j.applyUrl;
      setReadNote({
        ok: true,
        text: filled.length
          ? `Filled ${filled.join(", ")}.${j.method === "fallback" ? " This page has no structured job data, so check what was read." : ""}`
          : "Read the page, but every field it had was already filled in.",
      });
    } catch (err) {
      setReadNote({ ok: false, text: err instanceof Error ? err.message : "The page could not be read." });
    } finally {
      setReading(false);
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const payload = Object.fromEntries(fd.entries());

    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to save");
      setOpen(false);
      router.push(`/jobs/${json.job.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="primary"
        size="lg"
        onClick={() => {
          setSide(track);
          setOpen(true);
        }}
      >
        <Plus size={15} aria-hidden /> Add job manually
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        size="lg"
        title="Add a job manually"
        subtitle="For jobs you found yourself. The title is all you need to start."
      >
        <form ref={formRef} onSubmit={submit} className="space-y-4 px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Job title (required)" name="title" className="sm:col-span-2">
              <input
                id="title"
                name="title"
                required
                data-autofocus
                className={field}
                placeholder={TRACK_META[side].titlePlaceholder}
              />
            </Field>
            <Field label="Company" name="company">
              <input id="company" name="company" className={field} placeholder="Acme Ltd" />
            </Field>
            <Field label="Location" name="location">
              <input
                id="location"
                name="location"
                className={field}
                placeholder={locationExample || "Town, region"}
              />
            </Field>
            <Field
              label="Link to the job post"
              name="applyUrl"
              className="sm:col-span-2"
              hint="The exact posting, not a search page. Fill from the link reads the title, employer, salary, closing date and description from it - many boards allow it, LinkedIn and Indeed do not."
            >
              <div className="flex gap-2">
                <input
                  id="applyUrl"
                  name="applyUrl"
                  type="url"
                  className={field}
                  placeholder="https://www.totaljobs.com/job/…"
                />
                <Button type="button" size="lg" onClick={() => void readLink()} disabled={reading || busy} className="shrink-0">
                  {reading ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Wand2 size={14} aria-hidden />}
                  Fill from the link
                </Button>
              </div>
              {readNote && (
                <p className={`mt-1.5 text-2xs ${readNote.ok ? "text-emerald-300" : "text-amber-300"}`}>{readNote.text}</p>
              )}
            </Field>
          </div>

          {/* Two and three, not five. Tailwind's breakpoints watch the viewport,
              not this dialog, so `lg:grid-cols-5` packed five selects into 670px
              on a wide screen and clipped "United Kingdom" to "United King". */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Side" name="track">
              <select
                id="track"
                name="track"
                value={side}
                onChange={(e) => setSide(e.target.value as JobTrack)}
                className={field}
              >
                {ALL_TRACKS.map((t) => (
                  <option key={t} value={t}>
                    {TRACK_META[t].label}
                  </option>
                ))}
              </select>
            </Field>
            {/* 2026-11-29: the user's own countries first, then every country in
                the world. Keyed on the side so a Jobs Abroad job starts abroad. */}
            <Field label="Country" name="countryCode">
              <select
                key={side}
                id="countryCode"
                name="countryCode"
                defaultValue={side === "ABROAD" ? defaultCountry || "ZZ" : home}
                className={field}
              >
                <option value={home}>{countryName(home)}</option>
                <option value="ZZ">Not sure yet</option>
                {countries.length > 0 && (
                  <optgroup label="Your countries">
                    {countries.map((c) => (
                      <option key={c} value={c}>
                        {countryName(c)}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Every country">
                  {WORLD_COUNTRIES.filter(([c]) => c !== home && !countries.includes(c)).map(([c, n]) => (
                    <option key={c} value={c}>
                      {n}
                    </option>
                  ))}
                </optgroup>
              </select>
            </Field>
            <Field label="Work mode" name="workMode">
              <select id="workMode" name="workMode" defaultValue="UNKNOWN" className={field}>
                <option value="ONSITE">Onsite</option>
                <option value="HYBRID">Hybrid</option>
                <option value="REMOTE">Remote</option>
                <option value="UNKNOWN">Unspecified</option>
              </select>
            </Field>
            <Field label="Type" name="employmentType">
              <select id="employmentType" name="employmentType" defaultValue="FULL_TIME" className={field}>
                {Object.entries(EMPLOYMENT_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Level" name="experienceLevel">
              <select id="experienceLevel" name="experienceLevel" defaultValue="UNKNOWN" className={field}>
                <option value="UNKNOWN">Unspecified</option>
                <option value="INTERN">Internship</option>
                <option value="ENTRY">Entry level</option>
                <option value="GRADUATE">Graduate</option>
                <option value="JUNIOR">Junior</option>
                <option value="MID">Mid level</option>
                <option value="SENIOR">Senior</option>
              </select>
            </Field>
            <Field label="Category" name="category">
              {/* Keyed on the side so the default resets when the side changes. */}
              <select
                key={side}
                id="category"
                name="category"
                defaultValue={TRACK_META[side].defaultCategory}
                className={field}
              >
                {TRACK_CATEGORIES[side].map((k) => (
                  <option key={k} value={k}>
                    {CATEGORY_META[k]}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Posted on" name="postedAt">
              <input id="postedAt" name="postedAt" type="date" className={field} />
            </Field>
            <Field label="Closing date" name="closingAt">
              <input id="closingAt" name="closingAt" type="date" className={field} />
            </Field>
            <Field label="Status" name="status">
              <select id="status" name="status" defaultValue="NEW" className={field}>
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_META[s].label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Salary (as written)" name="salaryRaw">
            <input
              id="salaryRaw"
              name="salaryRaw"
              className={field}
              placeholder="As the advert puts it, e.g. 30,000 - 35,000 a year"
            />
          </Field>

          <Field
            label="Job description"
            name="description"
            hint="Claude reads this to score the fit and tailor the CV. Markdown is supported."
          >
            <textarea
              id="description"
              name="description"
              rows={7}
              className="w-full resize-y rounded-control border border-line bg-surface-2 px-2.5 py-2 text-base leading-relaxed text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70"
              placeholder="Paste the full job description here."
            />
          </Field>

          {error && (
            <p
              role="alert"
              className="rounded-control border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
            <p className="mr-auto max-w-sm text-2xs leading-relaxed text-fg-faint">
              Save it, then upload the job-description PDF on the job page and ask Claude to fill
              in the rest and score it.
            </p>
            <Button size="lg" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" size="lg" type="submit" disabled={busy}>
              {busy && <Loader2 size={14} className="animate-spin" aria-hidden />}
              Save job
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
