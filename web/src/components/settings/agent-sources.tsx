import { ExternalLink } from "lucide-react";
import type { McpMode } from "@/lib/mcp/settings";

/**
 * The job sites the app cannot search by itself and a person's own agent can, with how
 * to connect each. Shown on Settings > Sources. The README's "Job sources and API keys"
 * covers the same steps: change them together.
 */

const LINK = "text-accent-soft hover:underline";
const Out = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className={`${LINK} inline-flex items-center gap-1`}>
    {children} <ExternalLink size={10} aria-hidden />
  </a>
);
const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="break-all rounded bg-black/30 px-1 py-0.5 font-mono text-2xs text-fg">{children}</code>
);

function Way({ name, cost, children, note }: { name: string; cost: string; children: React.ReactNode; note: React.ReactNode }) {
  return (
    <details className="group rounded-control border border-line px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium text-fg marker:text-fg-faint">
        {name} <span className="ml-1 text-2xs font-normal text-fg-subtle">{cost}</span>
      </summary>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-fg-muted">{children}</ol>
      <p className="mb-1 mt-2 text-2xs leading-relaxed text-fg-subtle">{note}</p>
    </details>
  );
}

export function AgentSources({ mode, brave }: { mode: McpMode; brave: boolean }) {
  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-fg-subtle">
        Some sites give no key to an app like this one. A coding agent on this computer, such as Claude Code, can search
        them on your own account and put the good jobs on your board.{" "}
        {mode === "write" ? (
          <span className="text-emerald-300">
            Agents are switched on{brave ? ", and can search the web with your Brave key." : "."}
          </span>
        ) : (
          <>
            First{" "}
            <a href="/settings/agents" className={LINK}>
              connect one and choose Read and write
            </a>
            .
          </>
        )}
      </p>

      <Way
        name="Indeed"
        cost="Free"
        note="This works in Claude Code itself. The Chat tab here gives Claude Code only this app's own tools, so it cannot see Indeed."
      >
        <li>
          Open <Out href="https://claude.com/connectors/indeed">Indeed for Claude</Out>, add it to your Claude account and sign
          in to Indeed.
        </li>
        <li>
          Start Claude Code, signed in with the same Claude account. Type <Code>/mcp</Code>: Indeed is in the list.
        </li>
        <li>
          Ask for what you want and name your country, for example{" "}
          <em>&quot;Search Indeed in Canada for junior developer jobs in Toronto, and add the good ones to waypoint&quot;</em>.
        </li>
      </Way>

      <Way
        name="LinkedIn, Glassdoor and other blocked sites, through Apify"
        cost="$5 free a month, then paid"
        note="Runs stop when the free credit is used up, unless you are on a paid Apify plan. LinkedIn and Glassdoor do not allow automated collection in their own terms, so that choice is yours. Saving the page as a PDF and uploading it to the job is free and always works."
      >
        <li>
          Make a free account at <Out href="https://console.apify.com/sign-up">apify.com</Out>. It asks for no card.
        </li>
        <li>
          In a terminal, run <Code>claude mcp add --transport http apify https://mcp.apify.com</Code>
        </li>
        <li>
          Start Claude Code, type <Code>/mcp</Code>, choose apify and sign in.
        </li>
        <li>
          Ask it to <em>&quot;tell me what the run will cost before you start it&quot;</em>, every time.
        </li>
      </Way>
    </div>
  );
}
