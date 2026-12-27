import { Terminal } from "lucide-react";
import { CommandsBrowser } from "@/components/commands-browser";
import { ALL_COMMANDS, COMMAND_GROUPS } from "@/lib/commands";
import { APP_DIR } from "@/lib/paths";

export const metadata = { title: "Commands - Waypoint" };

/** The folder is this computer's, so it is read on request and never baked in by a build. */
export const dynamic = "force-dynamic";

/**
 * The commands, written down where they will actually look for them.
 *
 * Their words, 2026-09-10: *"I couldn't find all of these commands so can you add
 * those into the app with a description so when I need I can use them."*
 *
 * They existed in package.json, which names them without explaining any of
 * them, and in CLAUDE.md, which is written for the session rather than for them.
 * This is the same list with a description against every line, a copy button,
 * and the warnings attached to the commands that carry them rather than four
 * hundred lines away in a document.
 */
export default function CommandsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <Terminal size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Commands</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            {ALL_COMMANDS.length} commands across {COMMAND_GROUPS.length} groups, each with what it
            does and when to use it. Press{" "}
            <kbd className="rounded border border-line bg-surface-2 px-1 py-0.5 font-mono text-2xs text-fg-muted">
              /
            </kbd>{" "}
            to search.
          </p>
        </div>
      </header>

      <CommandsBrowser goTo={process.env.JOBHUNTER_SCRIPTS_DIR ? null : `cd "${APP_DIR}"`} />

      <p className="px-1 pb-2 text-2xs leading-relaxed text-fg-faint">
        You never have to run any of these yourself - ask in the Claude Code session and it does the
        work. This page is for the times you want to run one directly, or want to know what a
        command is about to do before it runs.
      </p>
    </div>
  );
}
