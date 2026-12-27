import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { AGENT_KEY_ENV, agentCliDisabled, agentEnv, agentWorkDir, findExecutable, safeModelName, type Executable } from "./exec";

/**
 * Claude Code as a chat connection - queue item 2b, 2026-11-22.
 *
 * Their words: "Is there a way to connect, claude code, codex, or gemini into
 * the app". The app starts the user's own `claude`, headless, once per message:
 *
 *   claude -p --output-format stream-json --verbose --include-partial-messages
 *          --tools ""                       no built-in tools: no shell, no files
 *          --strict-mcp-config --mcp-config {waypoint: this app's /api/mcp}
 *          --allowedTools mcp__waypoint__...  exactly what Settings > Agents allows
 *          --permission-prompts none        anything else is refused, never asked
 *          --setting-sources user           their own settings (sign-in helpers),
 *                                           never a project's (hooks, CLAUDE.md)
 *          --append-system-prompt-file      the chat's house rules and context
 *          --session-id <uuid> | --resume <uuid>
 *          [--model sonnet]
 *
 * and the question goes in on stdin, so nothing long is ever a command-line
 * argument (Windows caps a command line at 32,767 characters).
 *
 * So it is NOT shell access: the agent's only tools are the Waypoint MCP
 * server's, which go through the same checks as the app's own buttons. The app
 * never sees a login - Claude Code uses whatever the user signed into.
 *
 * Proved against Claude Code 2.1.330 on 2026-11-22 (events, --session-id then
 * --resume remembering the turn, --append-system-prompt-file, --tools "").
 */

export const CLAUDE_NPM_SCRIPT = "@anthropic-ai/claude-code/cli.js";
export const findClaude = (): Executable | null => findExecutable("claude", "JOBHUNTER_CLAUDE_PATH", CLAUDE_NPM_SCRIPT);

/** The model aliases Claude Code accepts. "" leaves it on the user's own default. */
export const CLAUDE_MODELS = [
  { id: "", label: "Claude Code's default" },
  { id: "sonnet", label: "Sonnet (latest)" },
  { id: "opus", label: "Opus (latest)" },
  { id: "haiku", label: "Haiku (latest)" },
];

export class AgentError extends Error {}

type RunOut = { code: number | null; stdout: string; stderr: string };

/** Run a short command (version, sign-in status) and collect its output. */
function runShort(exe: Executable, args: string[], useApiKey = false, timeoutMs = 20_000): Promise<RunOut> {
  return new Promise((resolve) => {
    const child = spawn(exe.cmd, [...exe.prefix, ...args], { cwd: agentWorkDir(), env: agentEnv(useApiKey), windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (b: Buffer) => (stdout += b.toString()));
    child.stderr.on("data", (b: Buffer) => (stderr += b.toString()));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: stderr + e.message });
    });
  });
}

const KEY_MISSING = `This connection is set to use ${AGENT_KEY_ENV}, but this computer has no such variable. Set it and restart the app, or untick it in Settings - AI models to use Claude Code's own sign-in.`;

export type ClaudeCheck = { ok: boolean; note: string; version?: string; found?: string };

/**
 * The connection test: is it installed, which version, and is it signed in.
 * Costs nothing - neither command talks to a model. The email address the
 * status reports is never passed on.
 */
export async function checkClaude(useApiKey = false): Promise<ClaudeCheck> {
  if (agentCliDisabled()) return { ok: false, note: "Agents cannot be started in this install (the Docker version has no agent CLI in it)." };
  const exe = findClaude();
  if (!exe) {
    return {
      ok: false,
      note:
        "Claude Code was not found on this computer. Install it (claude.com/claude-code), sign in once by running `claude` in a terminal, then test again. " +
        "If it is installed somewhere unusual, set JOBHUNTER_CLAUDE_PATH to the program's full path and restart the app.",
    };
  }
  if (useApiKey && !process.env[AGENT_KEY_ENV]) return { ok: false, found: exe.found, note: KEY_MISSING };
  const v = await runShort(exe, ["--version"]);
  if (v.code !== 0) return { ok: false, found: exe.found, note: `Found ${exe.found}, but it did not start: ${(v.stderr || v.stdout).trim().slice(0, 300)}` };
  const version = v.stdout.trim().split(/\s+/)[0];
  const s = await runShort(exe, ["auth", "status"], useApiKey);
  let status: { loggedIn?: boolean; authMethod?: string } = {};
  try {
    status = JSON.parse(s.stdout);
  } catch {
    /* an older version without `auth status` - say what is known */
  }
  if (status.loggedIn === false) {
    return { ok: false, version, found: exe.found, note: `Claude Code ${version} is installed but not signed in. Run \`claude\` in a terminal and sign in, then test again.` };
  }
  const how = useApiKey ? ` - using the ${AGENT_KEY_ENV} on this computer` : status.authMethod ? ` - signed in (${status.authMethod})` : "";
  return { ok: true, version, found: exe.found, note: `Claude Code ${version} found${how}.` };
}

/* ------------------------------------------------------------------ a turn */

export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "tool"; name: string; summary: string }
  | { type: "model"; model: string }
  | { type: "usage"; inputTokens: number; outputTokens: number; costUsd: number | null };

export type ClaudeTurn = {
  prompt: string;
  /** The chat's house rules and context, appended to Claude Code's own system prompt. */
  system: string;
  /** Resume this session, or start one with this id. */
  sessionId: string;
  resume: boolean;
  model?: string | null;
  /** The user chose their ANTHROPIC_API_KEY for this connection, not Claude Code's own sign-in. */
  useApiKey?: boolean;
  /** This app's MCP endpoint, or null when Settings > Agents has it off. */
  mcpUrl: string | null;
  /** The tools Settings > Agents allows, by their MCP name. */
  allowedTools: string[];
  signal: AbortSignal;
  timeoutMs?: number;
  /** A one-off job (a Setup draft): no saved session, so sessionId/resume are ignored. */
  ephemeral?: boolean;
};

/** "mcp__waypoint__list_jobs" + {track:"IT"} -> "list_jobs track IT". */
function describeTool(name: string, input: unknown): string {
  const short = name.replace(/^mcp__waypoint__/, "");
  if (!input || typeof input !== "object") return short;
  const bits = Object.entries(input as Record<string, unknown>)
    .filter(([, v]) => v !== undefined && v !== null && typeof v !== "object")
    .slice(0, 4)
    .map(([k, v]) => `${k} ${String(v).slice(0, 40)}`);
  return bits.length ? `${short} (${bits.join(", ")})` : short;
}

/**
 * One message to Claude Code. Yields text and thinking as they stream, each
 * tool call, the model that answered and the usage at the end. Throws
 * AgentError when the run fails; `resumeFailed` on it says the saved session
 * was not found, so the caller can start a new one.
 */
export async function* runClaude(turn: ClaudeTurn): AsyncGenerator<AgentEvent> {
  if (agentCliDisabled()) throw new AgentError("Agents cannot be started in this install.");
  const exe = findClaude();
  if (!exe) throw new AgentError("Claude Code was not found on this computer. Settings - AI models - Test says how to fix it.");
  // Never fall back to the other sign-in unasked: it may bill a different account.
  if (turn.useApiKey && !process.env[AGENT_KEY_ENV]) throw new AgentError(KEY_MISSING);

  /* In the agent's own folder, never os.tmpdir(): Next's file tracer evaluates
     path.join(os.tmpdir(), ...) at build time and tried to copy the whole
     Temp folder into the standalone output the desktop app is built from
     (found by build:check, 2026-11-22). The work folder's path exists only
     at run time, so the tracer leaves it alone. */
  const sysFile = path.join(agentWorkDir(), `.system-${randomUUID()}.md`);
  fs.writeFileSync(sysFile, turn.system, "utf8");
  const model = safeModelName(turn.model);
  const args = [
    ...exe.prefix,
    "-p",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--tools", "",
    "--setting-sources", "user",
    "--permission-prompts", "none",
    "--strict-mcp-config",
    ...(turn.mcpUrl
      ? ["--mcp-config", JSON.stringify({ mcpServers: { waypoint: { type: "http", url: turn.mcpUrl } } })]
      : []),
    ...(turn.mcpUrl && turn.allowedTools.length ? ["--allowedTools", turn.allowedTools.join(",")] : []),
    "--append-system-prompt-file", sysFile,
    ...(turn.ephemeral
      ? ["--no-session-persistence"]
      : turn.resume
        ? ["--resume", turn.sessionId]
        : ["--session-id", turn.sessionId]),
    ...(model ? ["--model", model] : []),
  ];

  const child = spawn(exe.cmd, args, { cwd: agentWorkDir(), env: agentEnv(turn.useApiKey), windowsHide: true });
  const kill = () => {
    if (child.exitCode === null) child.kill();
  };
  turn.signal.addEventListener("abort", kill);
  const timer = setTimeout(kill, turn.timeoutMs ?? 15 * 60_000);

  // Lines are split on \n here, never with readline: Electron's readline also
  // splits on U+2028, which can appear raw inside a JSON string.
  const queue: string[] = [];
  let buffered = "";
  let stderr = "";
  let ended = false;
  let wake: (() => void) | null = null;
  const poke = () => {
    wake?.();
    wake = null;
  };
  child.stdout.on("data", (b: Buffer) => {
    buffered += b.toString("utf8");
    let i: number;
    while ((i = buffered.indexOf("\n")) >= 0) {
      const line = buffered.slice(0, i).trim();
      buffered = buffered.slice(i + 1);
      if (line) queue.push(line);
    }
    poke();
  });
  child.stderr.on("data", (b: Buffer) => {
    stderr = (stderr + b.toString("utf8")).slice(-8000);
  });
  const exit = new Promise<number | null>((resolve) => {
    child.on("close", (code) => {
      if (buffered.trim()) queue.push(buffered.trim());
      ended = true;
      poke();
      resolve(code);
    });
    child.on("error", (e) => {
      stderr += `\n${e.message}`;
      ended = true;
      poke();
      resolve(null);
    });
  });
  child.stdin.on("error", () => undefined);
  child.stdin.end(turn.prompt, "utf8");

  let result: { is_error?: boolean; subtype?: string; result?: string; usage?: Record<string, number>; total_cost_usd?: number } | null = null;
  let sawText = false;
  let lastBlock: "text" | "thinking" | null = null;
  const toolSeen = new Set<string>();

  try {
    while (true) {
      if (!queue.length) {
        if (ended) break;
        await new Promise<void>((r) => (wake = r));
        continue;
      }
      const line = queue.shift()!;
      let e: Record<string, any>;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      if (e.type === "system" && e.subtype === "init" && typeof e.model === "string") {
        yield { type: "model", model: e.model };
      } else if (e.type === "stream_event") {
        const ev = e.event ?? {};
        if (ev.type === "content_block_start") {
          const kind = ev.content_block?.type;
          // A new block of text after earlier text: keep the two paragraphs apart.
          if (kind === "text" && sawText && lastBlock !== null) yield { type: "text", text: "\n\n" };
          lastBlock = kind === "text" ? "text" : kind === "thinking" ? "thinking" : lastBlock;
        } else if (ev.type === "content_block_delta") {
          if (ev.delta?.type === "text_delta" && ev.delta.text) {
            sawText = true;
            yield { type: "text", text: ev.delta.text };
          } else if (ev.delta?.type === "thinking_delta" && ev.delta.thinking) {
            yield { type: "thinking", text: ev.delta.thinking };
          }
        }
      } else if (e.type === "assistant") {
        // Whole messages repeat what the deltas already streamed; only tool calls are new here.
        for (const block of e.message?.content ?? []) {
          if (block?.type === "tool_use" && !toolSeen.has(block.id)) {
            toolSeen.add(block.id);
            yield { type: "tool", name: String(block.name), summary: describeTool(String(block.name), block.input) };
          }
        }
      } else if (e.type === "result") {
        result = e;
      }
    }
  } finally {
    clearTimeout(timer);
    turn.signal.removeEventListener("abort", kill);
    kill();
    fs.rm(sysFile, { force: true }, () => undefined);
  }

  const code = await exit;
  if (turn.signal.aborted) return;
  if (!result || result.is_error || (code !== 0 && code !== null)) {
    const said = (result?.result || stderr || "").trim();
    const err = new AgentError(
      said
        ? `Claude Code stopped: ${said.slice(0, 600)}`
        : `Claude Code exited without an answer (code ${code}).`,
    );
    (err as AgentError & { resumeFailed?: boolean }).resumeFailed =
      turn.resume && !sawText && /no conversation found|session.*(not found|does not exist)/i.test(said);
    throw err;
  }
  // A plain answer with no streamed text (an older version without partial messages).
  if (!sawText && result.result) yield { type: "text", text: result.result };
  const u = result.usage ?? {};
  yield {
    type: "usage",
    inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    outputTokens: u.output_tokens ?? 0,
    costUsd: typeof result.total_cost_usd === "number" ? result.total_cost_usd : null,
  };
}
