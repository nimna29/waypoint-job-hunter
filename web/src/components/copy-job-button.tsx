"use client";

import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    /* The clipboard API needs a secure context and is refused often enough
       over plain http://localhost variants to be worth a fallback. */
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
}

/** Two plain lines, title first - what the copy buttons put on the clipboard. */
export const jobAsText = (job: { title: string; company: string }) =>
  [job.title, job.company].filter((s) => s && s.trim()).join("\n");

/**
 * Copies a job's title and company as two plain lines, so the user can paste the
 * job straight into a chat message and say "do this one".
 *
 * The format is deliberately the one they already type by hand:
 *
 *     Junior AI Backend Engineer
 *     Acme Ltd (real estate investment group)
 *
 * Title first, company under it, nothing else. No URL, no score, no salary -
 * anything extra has to be deleted at the other end, which defeats the point.
 */
export function CopyJobButton({
  title,
  company,
  variant = "icon",
  className,
}: {
  title: string;
  company: string;
  /** "icon" for the dashboard Actions column, "button" for the job page header. */
  variant?: "icon" | "button";
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const text = jobAsText({ title, company });

  async function copy(e: React.MouseEvent) {
    // The whole table row is clickable; copying must not also open the job.
    e.preventDefault();
    e.stopPropagation();

    await copyText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const label = copied ? "Copied" : "Copy title + company";

  return (
    <button
      type="button"
      onClick={copy}
      title={copied ? "Copied" : `Copy:\n${text}`}
      aria-label={label}
      className={cn(
        "inline-flex shrink-0 items-center rounded-control font-medium ring-1 ring-inset transition",
        variant === "icon" ? "h-7 w-7 justify-center text-2xs" : "h-9 gap-1.5 px-3 text-base",
        copied
          ? "bg-emerald-500/15 text-emerald-200 ring-emerald-500/35"
          : "bg-surface-2 text-fg-subtle ring-line hover:bg-surface-3 hover:text-fg hover:ring-line-2",
        className,
      )}
    >
      {copied ? <Check size={variant === "icon" ? 11 : 14} /> : <Copy size={variant === "icon" ? 11 : 14} />}
      {variant === "button" && (copied ? "Copied" : "Copy")}
    </button>
  );
}
