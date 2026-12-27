"use client";

import { useEffect, useState } from "react";
import { Check, CircleAlert, Copy, Eye, Loader2, Pencil, Plug, PowerOff, ShieldCheck, Wrench } from "lucide-react";
import { Card, Chip, Panel } from "@/components/ui";
import { MCP_MODE_META, MCP_MODES, type McpClientSeen, type McpMode } from "@/lib/mcp/settings";
import { cn, formatDateTime } from "@/lib/utils";

type ToolInfo = { name: string; title: string; write: boolean; description: string };

const ICON = { size: 13, "aria-hidden": true } as const;
const MODE_ICON: Record<McpMode, React.ReactNode> = {
  off: <PowerOff {...ICON} />,
  read: <Eye {...ICON} />,
  write: <Pencil {...ICON} />,
};

/** The three agents with a known way to add an HTTP MCP server. */
function snippets(url: string) {
  return [
    {
      id: "claude",
      label: "Claude Code",
      where: "Run once in a terminal. Add --scope user to have it in every folder, not only the one you run it in.",
      code: `claude mcp add --transport http waypoint ${url}`,
    },
    {
      id: "codex",
      label: "Codex",
      where: "Add to ~/.codex/config.toml (on Windows, %USERPROFILE%\\.codex\\config.toml).",
      code: `[mcp_servers.waypoint]\nurl = "${url}"`,
    },
    {
      id: "gemini",
      label: "Gemini CLI",
      where: "Add to ~/.gemini/settings.json, inside the top-level object.",
      code: `"mcpServers": {\n  "waypoint": { "httpUrl": "${url}" }\n}`,
    },
  ];
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* The clipboard was refused - the text is still selectable. */
        }
      }}
      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-control border border-line bg-surface px-2 text-2xs text-fg-muted hover:text-fg"
    >
      {done ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />} {done ? "Copied" : "Copy"}
    </button>
  );
}

/** Settings > Agents: the MCP server's mode, how to connect, and its tools. */
export function AgentSettings({
  initialMode,
  clients,
  tools,
}: {
  initialMode: McpMode;
  clients: McpClientSeen[];
  tools: ToolInfo[];
}) {
  const [mode, setMode] = useState(initialMode);
  const [busy, setBusy] = useState<McpMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The address depends on how the app runs (dev 37370, desktop 37371, Docker 37372).
  const [url, setUrl] = useState("http://127.0.0.1:37370/api/mcp");
  const [tab, setTab] = useState("claude");
  useEffect(() => {
    const { protocol, hostname, port } = window.location;
    // 127.0.0.1, not localhost: Node tries IPv6 first for localhost, and the app listens on IPv4.
    const host = hostname === "localhost" ? "127.0.0.1" : hostname;
    setUrl(`${protocol}//${host}${port ? `:${port}` : ""}/api/mcp`);
  }, []);

  async function choose(next: McpMode) {
    if (next === mode) return;
    setBusy(next);
    setError(null);
    try {
      const r = await fetch("/api/settings/agents", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: next }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save.");
      setMode(j.mode);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const all = snippets(url);
  const current = all.find((s) => s.id === tab) ?? all[0];
  const groups = [
    { label: "Read", list: tools.filter((t) => !t.write) },
    { label: "Write - needs Read and write", list: tools.filter((t) => t.write) },
  ];

  return (
    <div className="space-y-5">
      <Panel title="What an agent may do" icon={<ShieldCheck {...ICON} className="text-accent" />}>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="What an agent may do">
          {MCP_MODES.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              disabled={busy !== null}
              onClick={() => choose(m)}
              className={cn(
                "flex flex-col justify-start rounded-control border p-3 text-left transition-colors",
                mode === m ? "border-accent/60 bg-accent/10" : "border-line bg-surface-2 hover:border-line-2",
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium text-fg">
                {busy === m ? <Loader2 size={13} className="animate-spin" aria-hidden /> : MODE_ICON[m]}
                {MCP_MODE_META[m].label}
                {mode === m && <Check size={13} className="ml-auto text-accent" aria-hidden />}
              </span>
              <span className="mt-1 block text-2xs leading-relaxed text-fg-subtle">{MCP_MODE_META[m].blurb}</span>
            </button>
          ))}
        </div>
        {error && (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-red-300">
            <CircleAlert size={13} className="mt-px shrink-0" aria-hidden /> {error}
          </p>
        )}
        <p className="mt-3 text-2xs leading-relaxed text-fg-subtle">
          An agent reads job adverts, and an advert is text written by a stranger - it can contain words aimed at
          the agent. So the app tells every agent to treat adverts as data, offers no tool that deletes anything,
          only ever appends to notes, and holds an import to the same rules as the board. Choose Read only when you
          want an agent to look and never write.
        </p>
      </Panel>

      <Panel title="Connect an agent" icon={<Plug {...ICON} className="text-accent" />}>
        <p className="text-xs text-fg-muted">
          The address, while the app is running: <code className="break-all text-fg">{url}</code>
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Agent">
          {all.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={tab === s.id}
              onClick={() => setTab(s.id)}
              className={cn(
                "h-7 rounded-control border px-2.5 text-2xs",
                tab === s.id ? "border-accent/60 bg-accent/10 text-fg" : "border-line text-fg-muted hover:text-fg",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="mt-2 rounded-control border border-line bg-surface-2 p-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-2xs text-fg-subtle">{current.where}</p>
            <CopyButton text={current.code} />
          </div>
          <pre className="mt-2 overflow-x-auto whitespace-pre font-mono text-2xs text-fg">{current.code}</pre>
        </div>
        <p className="mt-3 text-2xs leading-relaxed text-fg-subtle">
          Then start the agent and ask it something like <em>&quot;use waypoint to go through my collected adverts and add the good ones&quot;</em>.
          It works only while the app is open, and only from this computer.
          {mode === "off" && (
            <strong className="ml-1 font-medium text-amber-300">
              It is switched off above - choose Read only or Read and write first.
            </strong>
          )}
        </p>
        {clients.length > 0 && (
          <div className="mt-3">
            <h3 className="text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">Connected recently</h3>
            <ul className="mt-1 space-y-0.5 text-xs text-fg-muted">
              {clients.map((c) => (
                <li key={c.name}>
                  {c.name}
                  {c.version ? ` ${c.version}` : ""} <span className="text-fg-subtle">- {formatDateTime(c.at)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      <Panel title="The tools" icon={<Wrench {...ICON} className="text-accent" />} bodyClassName="p-0">
        {groups.map((g) => (
          <div key={g.label} className="border-b border-line last:border-b-0">
            <h3 className="px-4 pt-3 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">{g.label}</h3>
            <ul className="divide-y divide-line">
              {g.list.map((t) => (
                <li key={t.name} className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="font-mono text-xs text-fg">{t.name}</code>
                    <span className="text-xs text-fg-muted">{t.title}</span>
                    {t.write && mode !== "write" && <Chip className="bg-white/5 text-fg-subtle ring-white/10">off</Chip>}
                  </div>
                  <p className="mt-0.5 text-2xs leading-relaxed text-fg-subtle">{t.description}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Panel>

      <Card className="p-4">
        <p className="text-2xs leading-relaxed text-fg-subtle">
          <strong className="font-medium text-fg-muted">Claude Code in the Chat tab, too.</strong> Add it under{" "}
          <a href="/settings/ai" className="text-accent-soft hover:underline">Settings - AI models</a> (Claude Code,
          installed on this PC) and pick it above the message box. The app starts it for each message with no shell
          and no file access - only these tools, as far as the choice above allows - and each chat keeps its own
          session. Either way the agent runs on your own sign-in; the app never sees its login or its key.
        </p>
      </Card>
    </div>
  );
}
