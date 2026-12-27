"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { STATUS_META, STATUS_ORDER, KIND_META, KIND_ORDER } from "@/lib/research";
import { Button } from "../ui";
import { cn } from "@/lib/utils";

const selectCls =
  "h-8 rounded-control border border-line bg-surface-2 px-2 text-xs text-fg-muted outline-none transition hover:border-line-2 focus:border-accent/70";

/** The Research filters: a search box, the status, the kind and the archive. */
export function ResearchFilters({ total }: { total: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "" || v === "all") next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  };

  // Debounced, so typing does not fire a navigation per keystroke.
  useEffect(() => {
    const current = sp.get("q") ?? "";
    if (q === current) return;
    const t = setTimeout(() => set({ q: q.trim() || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const status = sp.get("status") ?? "all";
  const kind = sp.get("kind") ?? "all";
  const archived = sp.get("archived") === "1";
  const dirty = Boolean(sp.toString());

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-panel border border-line bg-surface px-3 py-2.5">
      <div className="relative min-w-[200px] flex-1">
        <Search
          size={14}
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint"
          aria-hidden
        />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Title, company, or anything in the notes"
          aria-label="Search your research"
          className="h-8 w-full rounded-control border border-line bg-surface-2 pl-8 pr-2.5 text-xs text-fg outline-none transition placeholder:text-fg-faint hover:border-line-2 focus:border-accent/70"
        />
      </div>

      <select value={status} onChange={(e) => set({ status: e.target.value })} aria-label="Status" className={selectCls}>
        <option value="all">Any status</option>
        {STATUS_ORDER.map((s) => (
          <option key={s} value={s}>
            {STATUS_META[s].label}
          </option>
        ))}
      </select>

      <select value={kind} onChange={(e) => set({ kind: e.target.value })} aria-label="Kind" className={selectCls}>
        <option value="all">Any kind</option>
        {KIND_ORDER.map((k) => (
          <option key={k} value={k}>
            {KIND_META[k].label}
          </option>
        ))}
      </select>

      <button
        onClick={() => set({ archived: archived ? null : "1" })}
        aria-pressed={archived}
        className={cn(
          "h-8 rounded-control px-2.5 text-xs font-medium ring-1 ring-inset transition",
          archived ? "bg-white/10 text-fg ring-line-2" : "bg-surface-2 text-fg-subtle ring-line hover:text-fg",
        )}
      >
        Archived
      </button>

      <span className="ml-auto text-2xs tabular-nums text-fg-faint">{total} shown</span>

      {dirty && (
        <Button size="sm" onClick={() => router.push(pathname)}>
          <X size={12} aria-hidden /> Clear
        </Button>
      )}
    </div>
  );
}
