"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Loader2, Search } from "lucide-react";
import { PopoverMenu } from "@/components/popover-menu";
import { cn } from "@/lib/utils";

/**
 * A search box over an API, in a popover, picking one row. Arrow keys and
 * Enter work. Used both ways round for interview decks: "link this deck to a
 * job" (over /api/jobs?q=) and "link a deck to this job" (over
 * /api/practice/decks?q=). Same shape as the chat's JobPicker.
 */
export function SearchPopover<T extends { id: string }>({
  anchorRef,
  open,
  onClose,
  url,
  pick,
  onPick,
  render,
  disabled,
  placeholder,
  empty,
  width = 400,
  align = "right",
}: {
  anchorRef: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  /** The search URL for a query. Called with "" when the box is empty. */
  url: (q: string) => string;
  /** Pull the rows out of the JSON response. */
  pick: (json: unknown) => T[];
  onPick: (row: T) => void;
  render: (row: T) => ReactNode;
  /** Rows that are shown but cannot be picked - already linked. */
  disabled?: (row: T) => boolean;
  placeholder: string;
  empty: string;
  width?: number;
  align?: "left" | "right";
}) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<T[] | null>(null);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const t = setTimeout(
      () => {
        fetch(url(q.trim()))
          .then((r) => r.json())
          .then((j) => {
            if (stale) return;
            setHits(pick(j));
            setActive(0);
          })
          .catch(() => !stale && setHits([]));
      },
      q.trim() ? 200 : 0,
    );
    return () => {
      stale = true;
      clearTimeout(t);
    };
    // url and pick are inline lambdas; the query and the open state drive this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q]);

  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-i="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function choose(row: T) {
    if (disabled?.(row)) return;
    onPick(row);
    setQ("");
  }

  return (
    <PopoverMenu anchorRef={anchorRef} open={open} onClose={onClose} width={width} align={align}>
      <div className="border-b border-line p-2">
        <label className="flex items-center gap-2 rounded-control border border-line bg-surface px-2 focus-within:border-line-2">
          <Search size={13} className="shrink-0 text-fg-faint" aria-hidden />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              const n = hits?.length ?? 0;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(n - 1, a + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === "Enter" && hits?.[active]) {
                e.preventDefault();
                choose(hits[active]);
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-8 min-w-0 flex-1 bg-transparent text-xs text-fg outline-none placeholder:text-fg-faint"
          />
        </label>
      </div>
      <div ref={list} role="listbox" className="h-64 overflow-y-auto py-1">
        {hits === null ? (
          <div className="grid h-full place-items-center text-fg-faint">
            <Loader2 size={14} className="animate-spin" aria-label="Loading" />
          </div>
        ) : hits.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-fg-faint">{empty}</p>
        ) : (
          hits.map((row, i) => {
            const off = disabled?.(row) ?? false;
            return (
              <button
                key={row.id}
                type="button"
                role="option"
                data-i={i}
                aria-selected={i === active}
                aria-disabled={off}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(row)}
                className={cn(
                  "flex w-full items-start gap-2 px-3 py-1.5 text-left transition",
                  i === active && !off && "bg-white/[0.06]",
                  off && "cursor-default opacity-50",
                )}
              >
                {render(row)}
              </button>
            );
          })
        )}
      </div>
    </PopoverMenu>
  );
}
