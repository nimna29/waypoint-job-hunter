import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { APP_DIR } from "./paths";

/**
 * Run one of the app's scripts (web/scripts) from the server - Back up DB,
 * Build my CV - and collect what it printed. Added 2026-11-21.
 *
 * Before this, each caller ran `npx tsx <script>` through a shell. A packaged
 * app has neither npx nor tsx, and the shell meant every argument had to be
 * quoted by hand. Now:
 *
 * - From a clone: Node itself runs the TypeScript with tsx loaded as a hook
 *   (`node --import tsx scripts/x.ts`). Same scripts, no npx, no shell.
 * - Packaged: `npm run build:scripts` has bundled each script into one
 *   JavaScript file in dist/scripts, and JOBHUNTER_SCRIPTS_DIR points there.
 *   They run on the Node inside the app (Electron's, with ELECTRON_RUN_AS_NODE).
 *
 * The scripts themselves are unchanged, so the CLI a Claude Code session uses
 * and the button in the app run exactly the same code.
 */

export type TaskResult = { ok: boolean; code: number | null; output: string };

/** ANSI colour codes, which make script output unreadable in a browser. */
export const plain = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "").trim();

const MAX_OUTPUT = 200_000;

/** `name` is the script's path under scripts/ without the extension: "vault", "sources/enrich". */
export function scriptCommand(name: string): { cmd: string; args: string[]; env: NodeJS.ProcessEnv } {
  if (!/^[a-z0-9][a-z0-9/-]*$/i.test(name) || name.includes("..")) throw new Error(`Bad script name: ${name}`);
  const bundled = process.env.JOBHUNTER_SCRIPTS_DIR;
  if (bundled) {
    const file = path.join(bundled, `${name}.cjs`);
    if (!fs.existsSync(file)) throw new Error(`The app is missing its ${name} script (${file}).`);
    return { cmd: process.execPath, args: [file], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } };
  }
  const file = path.join(APP_DIR, "scripts", `${name}.ts`);
  if (!fs.existsSync(file)) throw new Error(`No such script: scripts/${name}.ts`);
  return { cmd: process.execPath, args: ["--import", "tsx", file], env: process.env };
}

export function runScript(name: string, args: string[] = [], timeoutMs = 180_000): Promise<TaskResult> {
  return new Promise((resolve) => {
    let command: ReturnType<typeof scriptCommand>;
    try {
      command = scriptCommand(name);
    } catch (e) {
      resolve({ ok: false, code: null, output: e instanceof Error ? e.message : String(e) });
      return;
    }
    const child = spawn(command.cmd, [...command.args, ...args], {
      cwd: APP_DIR,
      env: command.env,
      windowsHide: true,
    });
    let output = "";
    const take = (b: Buffer) => {
      output += b.toString();
      // A runaway script must not be able to exhaust memory here.
      if (output.length > MAX_OUTPUT) output = output.slice(-MAX_OUTPUT);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);

    const timer = setTimeout(() => {
      child.kill();
      resolve({ ok: false, code: null, output: `${output}\nTimed out after ${timeoutMs / 1000}s.` });
    }, timeoutMs);

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, output });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, code: null, output: `${output}\n${err.message}` });
    });
  });
}
