"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Briefcase,
  Check,
  Copy,
  Database,
  FileText,
  GraduationCap,
  Inbox,
  Mic,
  Monitor,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { Card, Chip } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  COMMAND_GROUPS,
  haystack,
  type Command,
  type CommandGroup,
} from "@/lib/commands";

const ICONS = {
  monitor: Monitor,
  mic: Mic,
  search: Search,
  briefcase: Briefcase,
  "file-text": FileText,
  inbox: Inbox,
  database: Database,
  graduation: GraduationCap,
} as const;

function groupIcon(name: string) {
  return ICONS[name as keyof typeof ICONS] ?? Terminal;
}

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* The clipboard API needs a secure context and is refused often enough
         over plain http://localhost to be worth the old fallback. */
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(text);
    setTimeout(() => setCopied((c) => (c === text ? null : c)), 1800);
  }

  return { copied, copy };
}

function CopyButton({
  text,
  copied,
  onCopy,
  label = "Copy",
}: {
  text: string;
  copied: boolean;
  onCopy: (text: string) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onCopy(text)}
      title={copied ? "Copied" : `Copy: ${text}`}
      aria-label={copied ? "Copied" : label}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-control px-2 text-2xs font-medium ring-1 ring-inset transition",
        copied
          ? "bg-emerald-500/15 text-emerald-200 ring-emerald-500/35"
          : "bg-surface-2 text-fg-subtle ring-line hover:bg-surface-3 hover:text-fg hover:ring-line-2",
      )}
    >
      {copied ? <Check size={11} /> : <Copy size={11} />}
      {copied ? "Copied" : label}
    </button>
  );
}

/**
 * One command: the line you type, then what it is for.
 *
 * Everything is open. There is no expand control anywhere on this page,
 * because the reason it exists is that the descriptions were hidden - putting
 * them one click away would rebuild the same problem in a nicer font.
 */
function CommandRow({
  command,
  copied,
  onCopy,
}: {
  command: Command;
  copied: string | null;
  onCopy: (text: string) => void;
}) {
  return (
    <li className="border-b border-line px-4 py-3.5 last:border-0">
      <div className="flex items-start gap-2">
        <code className="min-w-0 flex-1 whitespace-pre-wrap break-words rounded-control bg-surface-2 px-2.5 py-1.5 font-mono text-xs leading-relaxed text-accent ring-1 ring-inset ring-line">
          {command.run}
        </code>
        <CopyButton text={command.run} copied={copied === command.run} onCopy={onCopy} />
      </div>

      <div className="mt-2 space-y-1.5 pl-0.5">
        <p className="text-sm leading-relaxed text-fg">
          {command.what}
          {command.common && (
            <Chip className="ml-2 align-middle bg-accent/10 text-accent ring-accent/25">
              Most used
            </Chip>
          )}
          {command.paid && (
            <Chip className="ml-2 align-middle bg-amber-500/10 text-amber-300 ring-amber-500/25">
              Costs money
            </Chip>
          )}
        </p>

        {command.when && <p className="text-xs leading-relaxed text-fg-subtle">{command.when}</p>}

        {command.flags && command.flags.length > 0 && (
          <ul className="space-y-1 pt-0.5">
            {command.flags.map((f) => (
              <li key={f.flag} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-2xs text-fg-muted">
                  {f.flag}
                </code>
                <span className="text-fg-faint">{f.what}</span>
              </li>
            ))}
          </ul>
        )}

        {command.warning && (
          <p className="flex items-start gap-2 rounded-control border border-amber-500/20 bg-amber-500/[0.06] px-2.5 py-2 text-xs leading-relaxed text-amber-200/90">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            <span>{command.warning}</span>
          </p>
        )}
      </div>
    </li>
  );
}

/** `goTo` is the line that opens the `web` folder, or null in an installed copy, which has no npm scripts. */
export function CommandsBrowser({ goTo }: { goTo: string | null }) {
  const [query, setQuery] = useState("");
  const { copied, copy } = useCopy();
  const inputRef = useRef<HTMLInputElement>(null);

  /* "/" jumps to the search box, which is the fastest way in when you have
     come here mid-task knowing roughly what the command was called. */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
      if (e.key === "Escape" && document.activeElement === inputRef.current) {
        setQuery("");
        inputRef.current?.blur();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const q = query.trim().toLowerCase();

  const groups: CommandGroup[] = useMemo(() => {
    if (!q) return COMMAND_GROUPS;
    /* Every whitespace-separated word has to appear somewhere, so "cv score"
       finds ats:score without needing the word order to match. */
    const terms = q.split(/\s+/);
    return COMMAND_GROUPS.map((g) => ({
      ...g,
      commands: g.commands.filter((c) => {
        const hay = haystack(g, c);
        return terms.every((t) => hay.includes(t));
      }),
    })).filter((g) => g.commands.length > 0);
  }, [q]);

  const matches = groups.reduce((n, g) => n + g.commands.length, 0);

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        {goTo ? (
          <>
            <div className="min-w-0">
              <p className="text-xs text-fg-subtle">
                Every command is typed in a terminal, from the{" "}
                <code className="rounded bg-white/5 px-1 py-0.5 font-mono text-2xs text-fg-muted">web</code>{" "}
                folder. Go there first:
              </p>
              <code className="mt-1.5 block break-all font-mono text-xs text-fg-muted">{goTo}</code>
            </div>
            <CopyButton text={goTo} copied={copied === goTo} onCopy={copy} label="Copy path" />
          </>
        ) : (
          <p className="text-xs text-fg-subtle">
            These commands are for a copy of the app run from its source code. This is the installed
            app, which does not include them: use the buttons in the app and in Settings instead.
          </p>
        )}
      </Card>

      <div className="sticky top-2 z-10">
        <div className="relative">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-faint"
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search - try backup, interview, cover letter, cost"
            aria-label="Search the commands"
            className="w-full rounded-control border border-line bg-surface py-2.5 pl-9 pr-9 text-sm text-fg placeholder:text-fg-faint focus:border-accent/50 focus:outline-none focus:ring-1 focus:ring-accent/30"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear the search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-fg-faint transition hover:bg-white/5 hover:text-fg"
            >
              <X size={14} />
            </button>
          )}
        </div>
        {q && (
          <p className="mt-1.5 px-1 text-2xs text-fg-faint">
            {matches} command{matches === 1 ? "" : "s"} match {`"${query.trim()}"`}
          </p>
        )}
      </div>

      {groups.length === 0 && (
        <Card className="px-5 py-10 text-center">
          <p className="text-base text-fg-muted">Nothing matches {`"${query.trim()}"`}</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-fg-faint">
            Try a plainer word - what the command is for rather than what it is called. Searching
            for &quot;pdf&quot;, &quot;money&quot; or &quot;interview&quot; works better than
            guessing a script name.
          </p>
        </Card>
      )}

      {groups.map((group) => {
        const Icon = groupIcon(group.icon);
        return (
          <section key={group.id} id={group.id} className="scroll-mt-4">
            <Card className="overflow-hidden">
              <div className="flex items-start gap-3 border-b border-line px-4 py-3">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
                  <Icon size={15} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold tracking-tight text-fg">{group.title}</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-fg-subtle">{group.blurb}</p>
                </div>
              </div>
              <ul>
                {group.commands.map((command) => (
                  <CommandRow
                    key={command.run}
                    command={command}
                    copied={copied}
                    onCopy={copy}
                  />
                ))}
              </ul>
            </Card>
          </section>
        );
      })}
    </div>
  );
}
