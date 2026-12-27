import fs from "fs";
import os from "os";
import path from "path";
import { DATA_ROOT } from "@/lib/paths";

/**
 * Finding and starting a coding agent the user installed themselves - queue
 * item 2b, 2026-11-22. Shared by the Claude Code runner and the connection test.
 *
 * Two rules here are security rules, not tidiness:
 *
 * 1. THE EXECUTABLE NEVER COMES FROM THE DATABASE. A connection row could
 *    arrive in a crafted .jhbackup, and a path stored in it would then be run
 *    the next time a chat message was sent. So the program is looked up on
 *    PATH (plus the installers' usual folders), or named by an environment
 *    variable the user sets on their own computer - never by a value the app
 *    stores or a request supplies.
 *
 * 2. THE CHILD GETS AN ALLOWLISTED ENVIRONMENT. The app's own environment holds
 *    DATABASE_URL, LLM_SECRET_KEY and whatever API keys web/.env lists. Only
 *    what a program needs to run, find its home folder and reach the network
 *    is passed on, plus every variable Claude Code itself signs in with - a
 *    gateway, a long-lived token, a profile, Bedrock, Vertex or Foundry. The
 *    app must not take a sign-in method away from it.
 *
 *    The one exception is ANTHROPIC_API_KEY, because the app's own Claude API
 *    connection reads the same name: passing it unasked would quietly bill
 *    that key instead of the user's sign-in. So it is the user's choice, on
 *    the connection (LlmProvider.apiKeyEnv, a tick box in Settings > AI models).
 */
export const AGENT_KEY_ENV = "ANTHROPIC_API_KEY";

/** Docker sets this: no agent CLI is installed in the image, and it must not offer one. */
export const agentCliDisabled = () => process.env.JOBHUNTER_NO_AGENT_CLI === "1";

const PASS =
  /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|USERNAME|USERDOMAIN|USER|LOGNAME|SHELL|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|COMMONPROGRAMFILES|TEMP|TMP|TMPDIR|LANG|LANGUAGE|LC_[A-Z]+|TZ|TERM|XDG_[A-Z_]+|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|HTTPS?_PROXY|NO_PROXY|ALL_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_USE_[A-Z_]+|CLAUDE_CODE_SKIP_[A-Z_]+_AUTH|CLAUDE_CODE_CLIENT_(CERT|KEY|KEY_PASSPHRASE)|ANTHROPIC_(?!API_KEY$)[A-Z0-9_]+|AWS_[A-Z_]+|CLOUD_ML_REGION|VERTEX_REGION_[A-Z0-9_]+|GOOGLE_[A-Z_]+|GCLOUD_PROJECT|AZURE_[A-Z_]+)$/i;

export function agentEnv(useApiKey = false): NodeJS.ProcessEnv {
  const env = {} as NodeJS.ProcessEnv;
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && PASS.test(k)) env[k] = v;
  if (useApiKey && process.env[AGENT_KEY_ENV]) env[AGENT_KEY_ENV] = process.env[AGENT_KEY_ENV];
  // The app may have been started from a GUI with a short PATH (macOS does this);
  // the installers' own folders make the agent's own helpers findable too.
  const extra = installDirs().filter((d) => !(env.PATH ?? "").split(path.delimiter).includes(d));
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  env[pathKey] = [env[pathKey], ...extra].filter(Boolean).join(path.delimiter);
  return env;
}

/** Where the official installers and package managers put a CLI, beyond PATH. */
function installDirs(): string[] {
  const home = os.homedir();
  return process.platform === "win32"
    ? [path.join(home, ".local", "bin"), path.join(process.env.APPDATA ?? "", "npm")]
    : [
        path.join(home, ".local", "bin"),
        path.join(home, ".claude", "local"),
        path.join(home, ".npm-global", "bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
      ];
}

const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

export type Executable = {
  /** What to start: the program itself, or node for an npm-installed script. */
  cmd: string;
  /** Arguments that go before the agent's own (the script path, for npm installs). */
  prefix: string[];
  /** The file found, for showing in Settings. */
  found: string;
};

/**
 * Locate a CLI by name. On Windows only a real .exe is started directly: since
 * Node's fix for CVE-2024-27980, a .cmd cannot be spawned without a shell, and
 * a shell is exactly what this module avoids. An npm install's claude.cmd is
 * followed to the script it wraps and run with node instead.
 */
export function findExecutable(name: string, envOverride: string, npmScript?: string): Executable | null {
  const override = process.env[envOverride]?.trim();
  if (override) return isFile(override) ? { cmd: override, prefix: [], found: override } : null;

  const dirs = [...(process.env.PATH ?? "").split(path.delimiter), ...installDirs()].filter(Boolean);
  if (process.platform !== "win32") {
    for (const d of dirs) if (isFile(path.join(d, name))) return { cmd: path.join(d, name), prefix: [], found: path.join(d, name) };
    return null;
  }
  for (const d of dirs) {
    const exe = path.join(d, `${name}.exe`);
    if (isFile(exe)) return { cmd: exe, prefix: [], found: exe };
  }
  if (npmScript) {
    for (const d of dirs) {
      if (!isFile(path.join(d, `${name}.cmd`))) continue;
      const script = path.join(d, "node_modules", ...npmScript.split("/"));
      const node = dirs.map((x) => path.join(x, "node.exe")).find(isFile);
      if (isFile(script) && node) return { cmd: node, prefix: [script], found: path.join(d, `${name}.cmd`) };
    }
  }
  return null;
}

/**
 * The folder the agent runs in: empty, the app's own, and never the repo - an
 * agent started in a clone would read its CLAUDE.md and project settings
 * (hooks included). Claude Code keys its saved sessions on this folder, which
 * is what lets a chat resume.
 */
export function agentWorkDir(): string {
  const dir = path.join(DATA_ROOT, "data", "agent");
  fs.mkdirSync(dir, { recursive: true });
  const readme = path.join(dir, "README.txt");
  if (!isFile(readme)) {
    fs.writeFileSync(
      readme,
      "Waypoint starts your coding agent in this folder when you chat with it in the app.\r\n" +
        "It is kept empty on purpose. Safe to delete; the app creates it again.\r\n",
    );
  }
  return dir;
}

/** A model name is passed as one argument; still, only a plain name is accepted. */
export const safeModelName = (m: string | null | undefined) =>
  m && /^[A-Za-z0-9][A-Za-z0-9._:\-[\]]{0,99}$/.test(m) ? m : null;
