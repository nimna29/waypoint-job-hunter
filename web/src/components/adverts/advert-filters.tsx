"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { EyeOff, Search, X } from "lucide-react";
import { useNavigation } from "@/components/navigation-progress";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";

const SELECT =
  "h-8 rounded-control border border-line bg-surface-2 px-2 text-xs text-fg-muted outline-none transition hover:border-line-2 focus:border-accent/70";

/** The filters on Collected adverts. They live in the address, so a refresh keeps them. */
export function AdvertFilters({ sources, hiddenCount }: { sources: string[]; /** null on the hidden list itself. */ hiddenCount: number | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const { run } = useNavigation();
  const [q, setQ] = useState(sp.get("q") ?? "");

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    // A different list starts from its top.
    next.delete("show");
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    const qs = next.toString();
    run("filters", () => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  // Debounced, so typing a word does not search on every letter.
  useEffect(() => {
    if (q.trim() === (sp.get("q") ?? "")) return;
    const t = setTimeout(() => set({ q: q.trim() || null }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const source = sp.get("source") ?? "";
  const hidden = sp.get("hidden") === "1";

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-panel border border-line bg-surface px-3 py-2.5">
      <div className="relative min-w-[200px] flex-1">
        <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint" aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Title, employer, place or any word in the advert"
          aria-label="Search the collected adverts"
          className="h-8 w-full rounded-control border border-line bg-surface-2 pl-8 pr-2.5 text-xs text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70"
        />
      </div>
      <select value={sp.get("days") ?? "14"} onChange={(e) => set({ days: e.target.value === "14" ? null : e.target.value })} aria-label="Posted within" className={SELECT}>
        <option value="3">Last 3 days</option>
        <option value="7">Last 7 days</option>
        <option value="14">Last 14 days</option>
        <option value="30">Last 30 days</option>
      </select>
      <select value={source} onChange={(e) => set({ source: e.target.value || null })} aria-label="Job board" className={SELECT}>
        <option value="">Every job board</option>
        {[...new Set([...sources, ...(source ? [source] : [])])].map((s) => (
          <option key={s} value={s}>{s}</option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => set({ hidden: hidden ? null : "1" })}
        aria-pressed={hidden}
        className={cn(
          "flex h-8 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium ring-1 ring-inset transition",
          hidden ? "bg-white/10 text-fg ring-line-2" : "bg-surface-2 text-fg-subtle ring-line hover:text-fg",
        )}
      >
        <EyeOff size={13} aria-hidden /> Hidden{hiddenCount ? ` (${hiddenCount})` : ""}
      </button>
      {sp.toString() && (
        <Button size="sm" onClick={() => { setQ(""); run("filters", () => router.replace(pathname, { scroll: false })); }}>
          <X size={12} aria-hidden /> Clear
        </Button>
      )}
    </div>
  );
}
