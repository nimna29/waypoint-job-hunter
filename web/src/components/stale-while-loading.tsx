"use client";

import { useNavigation } from "./navigation-progress";
import { cn } from "@/lib/utils";

/**
 * Fades the results while a new set is being fetched.
 *
 * React keeps the previous UI on screen through a transition, which is the
 * right behaviour - a table that blanked to a skeleton on every filter change
 * would flash constantly. But left undimmed, the old rows look like the answer
 * to the filter you just set, and on a slow query you can read a stale board
 * for a second without knowing it. Dimming says "these are the previous
 * results" without taking them away.
 *
 * `aria-busy` tells a screen reader the same thing, and pointer events are
 * dropped so a click cannot land on a row that is about to be replaced.
 */
export function StaleWhileLoading({
  children,
  className,
  /** Which navigation sources should dim this. */
  sources = ["filters"],
}: {
  children: React.ReactNode;
  className?: string;
  sources?: string[];
}) {
  const { pending, source } = useNavigation();
  const stale = pending && source !== null && sources.includes(source);

  return (
    <div
      aria-busy={stale}
      className={cn(
        "transition-opacity duration-200",
        stale && "pointer-events-none opacity-45",
        className,
      )}
    >
      {children}
    </div>
  );
}
