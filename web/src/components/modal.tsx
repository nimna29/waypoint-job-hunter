"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { IconButton } from "./ui";
import { cn } from "@/lib/utils";

/**
 * One dialog, used by both the ones in the app.
 *
 * Neither had the four things a dialog owes a keyboard user, and the two of
 * them disagreed about which they offered: "Add a job" could not be closed with
 * Escape at all, and neither trapped focus, so tabbing out of an open dialog
 * walked invisibly through the page underneath it while the backdrop still
 * covered the screen. Both are collected here so a third dialog cannot get it
 * wrong again:
 *
 *   - Escape closes it (unless a save is in flight, where closing would leave
 *     the user unsure whether the save happened).
 *   - Focus moves into the dialog on open and is returned to whatever opened it
 *     on close, so you are not dropped back at the top of the document.
 *   - Tab cycles inside the dialog rather than escaping to the page behind.
 *   - The body cannot scroll underneath, and the dialog is announced with its
 *     own title through aria-labelledby.
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  children,
  footer,
  /** A save is running - Escape and the backdrop stop closing it. */
  busy = false,
  size = "md",
  /** "alertdialog" for a destructive confirmation. */
  role = "dialog",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  busy?: boolean;
  size?: "md" | "lg";
  role?: "dialog" | "alertdialog";
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descId = useId();

  /*
   * `busy` and `onClose` are read through refs so that the effect below can
   * depend on `open` alone.
   *
   * Depending on them directly looks harmless and is not: `onClose` is written
   * at every call site as an inline arrow, so it is a new function on every
   * render, so the effect tore down and set itself up again on every render.
   * Each teardown ran the focus-restoring cleanup and each setup re-captured
   * document.activeElement - which meant the caret jumped back to the first
   * field mid-typing, and by the time the dialog actually closed the element it
   * "returned" focus to was one of its own inputs, gone from the DOM. Focus
   * landed on <body> and the keyboard user was back at the top of the page.
   */
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    returnTo.current = document.activeElement as HTMLElement | null;

    // Focus the first thing in the dialog rather than leaving the caret on the
    // button behind the backdrop. An explicit autoFocus in the content wins.
    const panel = panelRef.current;
    const preferred = panel?.querySelector<HTMLElement>("[data-autofocus]");
    (preferred ?? panel)?.focus();

    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !panel) return;

      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      // Only if it is still in the document - a dialog opened from a row that
      // the save then deleted has nothing to go back to.
      const back = returnTo.current;
      if (back && back.isConnected) back.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/65 p-4 backdrop-blur-sm sm:p-8"
      onMouseDown={(e) => {
        // Only a press that starts AND ends on the backdrop closes it - a drag
        // that began inside the dialog must not dismiss the form.
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? descId : undefined}
        tabIndex={-1}
        className={cn(
          "animate-fade-in my-auto w-full rounded-panel border border-line bg-surface shadow-2xl outline-none",
          size === "lg" ? "max-w-2xl" : "max-w-md",
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 id={titleId} className="flex items-center gap-2 text-base font-semibold text-fg">
              {icon}
              {title}
            </h2>
            {subtitle && (
              <p id={descId} className="mt-0.5 text-xs text-fg-subtle">
                {subtitle}
              </p>
            )}
          </div>
          <IconButton label="Close" size="sm" onClick={onClose} disabled={busy}>
            <X size={15} />
          </IconButton>
        </div>

        {children}

        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
