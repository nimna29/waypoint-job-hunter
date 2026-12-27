"use client";

import { useRouter } from "next/navigation";
import { useNavigation } from "./navigation-progress";
import { cn } from "@/lib/utils";

/**
 * Makes the WHOLE table row open the job, not just the title text.
 *
 * The title stays a real <Link>, and it is the row's only tab stop: making the
 * row itself focusable as well would double the number of stops on a forty-row
 * board and announce every job twice. So this adds mouse handling only. Clicks
 * that land on something already interactive (the apply link, the delete
 * button) are left alone, and so is a click that ends a text selection, which
 * would otherwise navigate away the moment you tried to copy a company name.
 */
export function JobRow({
  jobId,
  children,
  className,
}: {
  jobId: string;
  children: React.ReactNode;
  className?: string;
}) {
  const router = useRouter();
  const { run } = useNavigation();
  const href = `/jobs/${jobId}`;

  function open(e: React.MouseEvent<HTMLTableRowElement>) {
    const target = e.target as HTMLElement;
    if (target.closest("a, button, input, label, select, textarea, [role='dialog']")) return;
    // Dragging to select text ends in a click; do not treat that as navigation.
    if (window.getSelection()?.toString()) return;
    // Ctrl/cmd/middle-click should open a new tab rather than navigate in place.
    if (e.metaKey || e.ctrlKey) {
      window.open(href, "_blank", "noopener");
      return;
    }
    run("row", () => router.push(href));
  }

  return (
    <tr onClick={open} className={cn("cursor-pointer", className)}>
      {children}
    </tr>
  );
}
