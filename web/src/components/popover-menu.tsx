"use client";

import {
  useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

/**
 * A dropdown rendered into <body> rather than beside the button that opens it.
 *
 * Every sidebar panel on the job page is a Card with `overflow-hidden` - that
 * is what keeps its rounded corners - and the pipeline columns scroll their own
 * card lists. A menu positioned absolutely inside either one is clipped at the
 * container's edge, which is how the status picker came to show only the first
 * four of its nine statuses: Interview, Selected, Not Selected, Ghosted and
 * Archived were cut off below the panel and could not be reached at all.
 *
 * A portal escapes both. The menu is re-placed on scroll and resize so it stays
 * under its trigger, flips above it when the space below cannot hold it, and is
 * pulled back inside the viewport horizontally.
 */
export function PopoverMenu({
  anchorRef,
  open,
  onClose,
  align = "left",
  width = "anchor",
  className,
  children,
}: {
  /** The button the menu hangs from. */
  anchorRef: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  /** Which edge of the menu lines up with the same edge of the trigger. */
  align?: "left" | "right";
  /** Match the trigger's width, or a fixed pixel width. */
  width?: "anchor" | number;
  className?: string;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width?: number } | null>(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const el = menuRef.current;
    const gap = 4;

    /* Above the trigger when the space below cannot hold the whole menu and the
       space above can - otherwise the last options sit off the bottom of the
       screen, which is the same failure in a different place. */
    const h = el?.offsetHeight ?? 0;
    const flipUp = h > 0 && r.bottom + gap + h > window.innerHeight && r.top - gap > h;

    const w = el?.offsetWidth ?? (width === "anchor" ? r.width : width);
    const wanted = align === "right" ? r.right - w : r.left;
    const left = Math.min(Math.max(8, wanted), Math.max(8, window.innerWidth - w - 8));

    setPos({
      top: flipUp ? r.top - gap - h : r.bottom + gap,
      left,
      width: width === "anchor" ? r.width : width,
    });
  }, [align, anchorRef, width]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
    window.addEventListener("resize", place);
    /* Capture phase, so a scroll in ANY ancestor moves the menu with its
       trigger instead of leaving it floating over the page. */
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        ref={menuRef}
        role="menu"
        style={{
          top: pos?.top ?? 0,
          left: pos?.left ?? 0,
          width: pos?.width ?? (typeof width === "number" ? width : undefined),
        }}
        className={cn(
          "animate-fade-in fixed z-50 max-h-[min(24rem,calc(100vh-2rem))] overflow-y-auto rounded-lg border border-line bg-surface-2 py-1 shadow-xl",
          /* The first render happens before the menu has been measured.
             useLayoutEffect settles the position before the browser paints, so
             this never shows - it only stops a flash at 0,0 if it ever does. */
          !pos && "invisible",
          className,
        )}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}
