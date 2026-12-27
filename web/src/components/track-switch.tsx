"use client";

import { useRouter, usePathname } from "next/navigation";
import { Laptop, Plane, Wrench } from "lucide-react";
import type { JobCategory, JobTrack } from "@prisma/client";
import { TRACK_COOKIE, TRACK_META, TRACK_CATEGORIES, TRACKS } from "@/lib/track";
import { useNavigation } from "./navigation-progress";
import { cn } from "@/lib/utils";

const ICONS: Record<JobTrack, typeof Laptop> = { IT: Laptop, OTHER: Wrench, ABROAD: Plane };

/** The board remembers its filters under this key - see filter-bar.tsx. */
const FILTER_KEY = "job-hunter:board-filters";

/**
 * The switch between the two sides of the search: IT, which is the career, and
 * Other jobs, the backup plan. Added 2026-10-01.
 *
 * It sets a cookie and nothing else, so the choice survives "Clear all", a
 * bookmark, a restart and the job page's Back link - and every server page that
 * cares (the dashboard, the pipeline) reads the same value.
 *
 * A category filter is the one filter that does not carry across: "CNC &
 * Machining" does not exist on the IT side, and leaving it in the URL would
 * open the other board empty and look like a bug. It is dropped from the URL
 * and from the remembered filters together.
 */
export function TrackSwitch({
  track,
  newCounts,
}: {
  track: JobTrack;
  /** Untriaged jobs waiting on each side, so a quiet side is visible at a glance. */
  newCounts?: Partial<Record<JobTrack, number>>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { run, pending } = useNavigation();

  function choose(next: JobTrack) {
    if (next === track || pending) return;
    document.cookie = `${TRACK_COOKIE}=${next.toLowerCase()}; path=/; max-age=31536000; samesite=lax`;

    const params = new URLSearchParams(window.location.search);
    const category = params.get("category");
    const dropCategory = category && !TRACK_CATEGORIES[next].includes(category as JobCategory);
    if (dropCategory) {
      params.delete("category");
      try {
        const stored = new URLSearchParams(window.localStorage.getItem(FILTER_KEY) ?? "");
        stored.delete("category");
        window.localStorage.setItem(FILTER_KEY, stored.toString());
      } catch {
        /* storage blocked - the URL is what matters */
      }
    }

    run("track", () => {
      if (dropCategory) {
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      } else {
        router.refresh();
      }
    });
  }

  return (
    <div
      role="radiogroup"
      aria-label="Which side of the job search"
      className="flex h-9 items-center gap-0.5 rounded-control border border-line bg-surface-2 p-0.5"
    >
      {TRACKS.map((t) => {
        const on = t === track;
        const Icon = ICONS[t];
        const count = newCounts?.[t];
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => choose(t)}
            title={TRACK_META[t].blurb}
            className={cn(
              "flex h-full items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-medium ring-1 ring-inset transition",
              on ? TRACK_META[t].on : "text-fg-subtle ring-transparent hover:text-fg",
            )}
          >
            <Icon size={13} aria-hidden />
            {TRACK_META[t].label}
            {count != null && count > 0 && (
              <span
                className={cn(
                  "grid h-4 min-w-4 place-items-center rounded-full px-1 text-2xs tabular-nums",
                  on ? "bg-black/25" : "bg-white/[0.06] text-fg-faint",
                )}
                aria-label={`${count} new`}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
