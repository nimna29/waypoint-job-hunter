/**
 * The desktop app's own Postgres - no Docker, nothing for the user to install.
 * Added 2026-11-21 (Part 3 of making the app installable).
 *
 * The binaries come from the @embedded-postgres/<platform> packages (Postgres
 * 17, the same major version as the Docker image the repo uses). This file
 * drives them with pg_ctl rather than through the embedded-postgres wrapper,
 * for two reasons found reading the wrapper's code:
 *   - on Windows it stops the server with `taskkill /f`, an unclean shutdown
 *     that forces crash recovery on every launch;
 *   - it cannot pick up a server left running by an app that crashed.
 * pg_ctl does both properly: `stop -m fast` is a clean shutdown, and `status`
 * finds a server that is still up, whose port is then read from postmaster.pid.
 *
 * The cluster lives in the user's app-data folder and survives updates.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const DB_NAME = "jobhunter";
export const DB_USER = "jobhunter";
const EXE = process.platform === "win32" ? ".exe" : "";

/** The @embedded-postgres package for this computer. */
export function platformPackage() {
  const arch = os.arch();
  switch (process.platform) {
    case "win32":
      return "windows-x64";
    case "darwin":
      return `darwin-${arch}`;
    case "linux":
      return `linux-${arch}`;
    default:
      throw new Error(`Waypoint has no built-in database for ${process.platform}.`);
  }
}

/**
 * The folder holding bin/, lib/ and share/. Packaged, electron-builder copies it
 * to resources/postgres (asar cannot hold executables); from a checkout it is
 * read straight out of node_modules.
 */
export function pgRoot({ packaged, resourcesPath, desktopDir }) {
  const root = packaged
    ? path.join(resourcesPath, "postgres")
    : path.join(desktopDir, "node_modules", "@embedded-postgres", platformPackage(), "native");
  if (!fs.existsSync(path.join(root, "bin", `pg_ctl${EXE}`))) {
    throw new Error(`The built-in database is missing from ${root}.`);
  }
  return root;
}

/** Run a Postgres tool and collect what it printed. */
function run(bin, args, { log, quiet = false, stdio } = {}) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      windowsHide: true,
      // pg_ctl start leaves the server holding whatever handles it inherited;
      // a pipe here would never close, so `start` passes "ignore".
      stdio: stdio ?? ["ignore", "pipe", "pipe"],
      env: { ...process.env, LC_ALL: "C", LC_MESSAGES: "C" },
    });
    let out = "";
    child.stdout?.on("data", (b) => (out += b));
    child.stderr?.on("data", (b) => (out += b));
    child.on("error", (e) => resolve({ code: -1, out: `${out}${e.message}` }));
    child.on("close", (code) => {
      if (!quiet && out.trim()) log?.(`[${path.basename(bin)}] ${out.trim()}`);
      resolve({ code, out });
    });
  });
}

/** Is a TCP port free on 127.0.0.1? */
export function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)));
  });
}

/** The preferred port if it is free, else any free port the OS hands out. */
export async function choosePort(preferred) {
  if (preferred && (await portFree(preferred))) return preferred;
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** The port a running cluster is on - line 4 of postmaster.pid. */
function runningPort(dataDir) {
  try {
    const lines = fs.readFileSync(path.join(dataDir, "postmaster.pid"), "utf8").split(/\r?\n/);
    const port = Number(lines[3]);
    return Number.isInteger(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

/**
 * Start the database, creating the cluster on first run.
 *
 * `state` is the small JSON the caller keeps in app-data: the password made at
 * first run and the last port used. Returns { port, password, stop }.
 */
export async function startPostgres({ root, dataDir, state, saveState, log }) {
  const bin = (name) => path.join(root, "bin", `${name}${EXE}`);
  const logFile = path.join(path.dirname(dataDir), "logs", "postgres.log");
  fs.mkdirSync(path.dirname(logFile), { recursive: true });

  if (!state.password) {
    state.password = crypto.randomBytes(24).toString("hex");
    saveState(state);
  }

  // First run: make the cluster.
  if (!fs.existsSync(path.join(dataDir, "PG_VERSION"))) {
    if (fs.existsSync(dataDir) && fs.readdirSync(dataDir).length) {
      throw new Error(`${dataDir} is not empty but holds no database. Move it aside and start again.`);
    }
    log(`Creating the database in ${dataDir}`);
    const pwfile = path.join(os.tmpdir(), `jh-pg-${crypto.randomBytes(6).toString("hex")}`);
    fs.writeFileSync(pwfile, `${state.password}\n`, { mode: 0o600 });
    try {
      const r = await run(
        bin("initdb"),
        [
          `--pgdata=${dataDir}`,
          `--username=${DB_USER}`,
          `--pwfile=${pwfile}`,
          "--auth=scram-sha-256",
          "--encoding=UTF8",
          // The builtin provider (Postgres 17) gives Unicode-aware lower() and
          // ILIKE with no dependency on the operating system's locales, so a
          // search behaves the same on Windows, macOS and Linux.
          "--locale=C",
          "--locale-provider=builtin",
          "--builtin-locale=C.UTF-8",
          "--no-instructions",
        ],
        { log },
      );
      if (r.code !== 0) throw new Error(`Could not create the database:\n${r.out.trim()}`);
    } finally {
      fs.rmSync(pwfile, { force: true });
    }
    fs.appendFileSync(
      path.join(dataDir, "postgresql.conf"),
      "\n# Waypoint desktop - the port and listen address are rewritten at every launch.\ninclude_if_exists = 'jobhunter.conf'\n",
    );
  }

  // A server left running by an app that crashed: reuse it as it is.
  const status = await run(bin("pg_ctl"), ["status", "-D", dataDir], { quiet: true });
  let port = status.code === 0 ? runningPort(dataDir) : null;

  if (port) {
    log(`The database was still running on port ${port} - reusing it.`);
  } else {
    port = await choosePort(state.pgPort || 54330);
    fs.writeFileSync(
      path.join(dataDir, "jobhunter.conf"),
      [
        `port = ${port}`,
        "listen_addresses = '127.0.0.1'",
        // No Unix socket: nothing here uses one, and /tmp is not ours to write.
        "unix_socket_directories = ''",
        "max_connections = 40",
        "",
      ].join("\n"),
    );
    const r = await run(bin("pg_ctl"), ["start", "-D", dataDir, "-l", logFile, "-w", "-t", "120"], {
      log,
      stdio: "ignore",
    });
    if (r.code !== 0) {
      let tail = "";
      try {
        tail = fs.readFileSync(logFile, "utf8").trim().split(/\r?\n/).slice(-15).join("\n");
      } catch {}
      throw new Error(`The database would not start (pg_ctl exit ${r.code}).\n${tail}`);
    }
    log(`Database started on port ${port}.`);
  }

  if (state.pgPort !== port) {
    state.pgPort = port;
    saveState(state);
  }

  return {
    port,
    password: state.password,
    /** A clean shutdown. Safe to call twice. */
    stop: async () => {
      const r = await run(bin("pg_ctl"), ["stop", "-D", dataDir, "-m", "fast", "-w", "-t", "30"], { log, quiet: true });
      log(r.code === 0 ? "Database stopped." : `Database stop: ${r.out.trim()}`);
    },
  };
}
