"use client";

import { useState } from "react";
import { Copy, Check, FileText, Mail, AlignLeft, ChevronDown, Download } from "lucide-react";
import type { Document } from "@prisma/client";
import { renderMarkdown } from "@/lib/markdown";
import { formatDate, cn } from "@/lib/utils";

const KIND_META: Record<string, { label: string; icon: React.ReactNode; accent: string }> = {
  "profile-paragraph": {
    label: "CV profile paragraph",
    icon: <AlignLeft size={13} />,
    accent: "text-sky-300",
  },
  cv: { label: "Tailored CV", icon: <FileText size={13} />, accent: "text-indigo-300" },
  "cover-letter": { label: "Cover letter", icon: <Mail size={13} />, accent: "text-emerald-300" },
};

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // clipboard API blocked - fall back to a hidden textarea
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-control border px-2.5 text-2xs font-medium transition",
        copied
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
          : "border-line bg-surface-2 text-fg-subtle hover:border-line-2 hover:text-fg",
      )}
    >
      {copied ? <Check size={11} aria-hidden /> : <Copy size={11} aria-hidden />}
      {copied ? "Copied" : label}
    </button>
  );
}

/**
 * Cover letters download as a real .docx, built from the CV template so the
 * two documents match. A plain <a> rather than a fetch: the browser handles
 * the Content-Disposition and the file lands in Downloads with no JavaScript.
 */
function DownloadDocx({ docId }: { docId: string }) {
  return (
    <a
      href={`/api/documents/${docId}/docx`}
      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-control border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-2xs font-medium text-emerald-300 transition hover:border-emerald-400/60 hover:bg-emerald-500/20"
    >
      <Download size={11} aria-hidden /> Word (.docx)
    </a>
  );
}

/**
 * Renders the CV paragraph / cover letter that Claude generated for this job,
 * each with a one-click copy so the user can paste straight into Word.
 */
export function DocumentPanel({ documents }: { documents: Document[] }) {
  const [open, setOpen] = useState<string | null>(documents[0]?.id ?? null);

  if (documents.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-line px-4 py-7 text-center">
        <p className="text-xs text-fg-subtle">No application text generated yet.</p>
        <p className="mt-1.5 text-2xs leading-relaxed text-fg-faint">
          Ask Claude Code, naming this job:
        </p>
        <div className="mt-2 space-y-1">
          <code className="block rounded bg-surface-2 px-2 py-1 text-2xs text-sky-300">
            write the CV paragraph for this job
          </code>
          <code className="block rounded bg-surface-2 px-2 py-1 text-2xs text-sky-300">
            write a cover letter for this job
          </code>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {documents.map((doc) => {
        const meta = KIND_META[doc.kind] ?? {
          label: doc.kind,
          icon: <FileText size={13} />,
          accent: "text-fg-muted",
        };
        const isOpen = open === doc.id;
        const words = doc.content.trim().split(/\s+/).filter(Boolean).length;

        return (
          <div
            key={doc.id}
            className="overflow-hidden rounded-lg border border-line bg-surface-2"
          >
            <div className="flex items-center gap-2 px-3 py-2">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : doc.id)}
                aria-expanded={isOpen}
                className="flex min-w-0 flex-1 items-center gap-2 rounded text-left"
              >
                <ChevronDown
                  size={13}
                  aria-hidden
                  className={cn("shrink-0 text-fg-faint transition", isOpen && "rotate-180")}
                />
                <span className={meta.accent}>{meta.icon}</span>
                <span className="truncate text-sm font-medium text-fg">{doc.title}</span>
                <span className="shrink-0 text-2xs text-fg-faint">
                  {words} words · v{doc.version} · {formatDate(doc.updatedAt)}
                </span>
              </button>
              {doc.kind === "cover-letter" && <DownloadDocx docId={doc.id} />}
              <CopyButton text={doc.content} />
            </div>

            {isOpen && (
              <div className="border-t border-line px-4 py-3">
                <div
                  className="prose-jd"
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(doc.content) }}
                />
                <div className="mt-3 flex items-center gap-2 border-t border-line pt-2.5">
                  <CopyButton text={doc.content} label="Copy markdown" />
                  <CopyButton
                    text={doc.content
                      .replace(/^#{1,6}\s+/gm, "")
                      .replace(/\*\*(.+?)\*\*/g, "$1")
                      .replace(/\*(.+?)\*/g, "$1")
                      .replace(/^[-*]\s+/gm, "• ")
                      .replace(/\[(.+?)\]\((.+?)\)/g, "$1")
                      .trim()}
                    label="Copy plain text for Word"
                  />
                  {doc.kind === "cover-letter" && (
                    <div className="ml-auto">
                      <DownloadDocx docId={doc.id} />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
