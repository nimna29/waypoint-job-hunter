/**
 * Waypoint - Job Hunter as a desktop app - the Electron main process. Added 2026-11-21,
 * Part 3 of making the app installable. Their words: "Right now running the app
 * is bit hassel you know."
 *
 * What a launch does, in order:
 *   1. one window only - a second launch focuses the first;
 *   2. starts the app's own Postgres in the user's app-data folder (postgres.js);
 *   3. creates the database and applies any pending migration (migrate.js);
 *   4. starts the built Next.js server on Electron's own Node, on 127.0.0.1;
 *   5. shows it in a window. Links to anywhere else open in the real browser.
 * Quitting stops the server and shuts the database down cleanly.
 *
 * WHERE THINGS LIVE (app-data = %APPDATA%\Waypoint - Job Hunter, ~/Library/
 * Application Support/Waypoint - Job Hunter, ~/.config/Waypoint - Job Hunter -
 * or the old "Job Hunter" folder for an install from before the rename; the
 * Windows portable zip uses the "Waypoint Data" folder beside its .exe;
 * JOBHUNTER_DESKTOP_HOME overrides all - see dataFolder()):
 *   app-data/postgres/   the database cluster
 *   app-data/home/       the data folder (JOBHUNTER_HOME): profile/, data/ ...
 *   app-data/logs/       main.log, server.log, postgres.log
 *   app-data/state.json  database password and the ports last used
 *   app-data/llm-secret  the key that opens stored AI API keys
 *
 * It never uses port 37370 - that is the developer's `npm run dev`.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from "electron";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { choosePort, DB_NAME, DB_USER, pgRoot, startPostgres } from "./postgres.js";
import { ensureDatabase, migrate } from "./migrate.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(HERE, "..");
const RESERVED_PORT = 37370;

/** What the window title and dialogs call the app; the full name is productName. */
const SHORT_NAME = "Waypoint";

/*
 * The app-data folder is named after productName ("Waypoint - Job Hunter").
 * Not plain "Waypoint": HashiCorp's waypoint CLI keeps %APPDATA%\waypoint, and
 * Windows and macOS do not tell the two apart by case.
 */
const APP_FOLDER = "Waypoint - Job Hunter";
const PORTABLE_FOLDER = "Waypoint Data";
/*
 * The names from before the rename (2026-11-22). Kept only to be FOUND, never
 * created: an install from then has its database in them, and opening a new,
 * empty folder instead would look like every job had been lost.
 */
const OLD_APP_FOLDER = "Job Hunter";
const OLD_PORTABLE_FOLDER = "Job Hunter Data";

app.setName(APP_FOLDER);
app.setPath("userData", dataFolder());

/** A folder this process can really write to - on Windows accessSync(W_OK) ignores folder permissions. */
function writable(dir) {
  try {
    if (!fs.statSync(dir).isDirectory()) return false;
    const probe = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, "");
    fs.rmSync(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * A data folder that already holds a database, so it is someone's data and not
 * a fresh start. A function declaration on purpose, like writable(): dataFolder()
 * runs above, while this file is still loading, and a const would not exist yet.
 */
function hasDatabase(dir) {
  return fs.existsSync(path.join(dir, "postgres"));
}

/**
 * Where everything is kept. JOBHUNTER_DESKTOP_HOME wins (tests). Then the
 * Windows PORTABLE zip: it ships a "Waypoint Data" folder beside the .exe, and
 * when that folder is there the app keeps everything in it, so the app and its
 * data travel together on a USB stick or between PCs. If the folder cannot be
 * written to (unzipped somewhere read-only) it falls back to app-data rather
 * than failing. The installer never creates that folder.
 *
 * Each place has an old name from before the rename. The old folder is used
 * when it holds a database and the new one does not - which also covers a
 * portable user who copies their "Job Hunter Data" into the new zip, beside the
 * empty "Waypoint Data" it ships with.
 */
function dataFolder() {
  if (process.env.JOBHUNTER_DESKTOP_HOME) return path.resolve(process.env.JOBHUNTER_DESKTOP_HOME);
  const prefer = (fresh, old) => (!hasDatabase(fresh) && hasDatabase(old) ? old : fresh);

  if (app.isPackaged && process.platform === "win32") {
    const exeDir = path.dirname(process.execPath);
    const fresh = path.join(exeDir, PORTABLE_FOLDER);
    const old = path.join(exeDir, OLD_PORTABLE_FOLDER);
    const usable = [fresh, old].filter(writable);
    if (usable.length === 2) return prefer(fresh, old);
    if (usable.length === 1) return usable[0];
    /* not the portable build, or read-only - use app-data */
  }
  const appData = app.getPath("appData");
  return prefer(path.join(appData, APP_FOLDER), path.join(appData, OLD_APP_FOLDER));
}

const USER_DATA = app.getPath("userData");
const LOG_DIR = path.join(USER_DATA, "logs");
const STATE_FILE = path.join(USER_DATA, "state.json");
const DATA_HOME = path.join(USER_DATA, "home");
fs.mkdirSync(LOG_DIR, { recursive: true });
fs.mkdirSync(DATA_HOME, { recursive: true });

/** The built web app: resources/web when packaged, desktop/build/web from a checkout. */
const WEB_DIR = app.isPackaged ? path.join(process.resourcesPath, "web") : path.join(DESKTOP_DIR, "build", "web");

/* ------------------------------------------------------------------ log */

const mainLog = fs.createWriteStream(path.join(LOG_DIR, "main.log"), { flags: "a" });
function log(msg) {
  const line = `${new Date().toISOString()} ${msg}`;
  mainLog.write(`${line}\n`);
  if (!app.isPackaged) console.log(line);
}

/* ---------------------------------------------------------------- state */

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {};
  }
}
function saveState(s) {
  fs.writeFileSync(STATE_FILE, `${JSON.stringify(s, null, 2)}\n`, { mode: 0o600 });
}

/* --------------------------------------------------------------- server */

let server = null;
let db = null;
let win = null;
let appUrl = null;
const LOADING_FILE = path.join(HERE, "loading.html");
const LOADING_URL = pathToFileURL(LOADING_FILE).href;

/** True only for a URL on the app's own origin (scheme, host and port). */
function isApp(url) {
  if (!appUrl) return false;
  try {
    return new URL(url).origin === new URL(appUrl).origin;
  } catch {
    return false;
  }
}

/**
 * Electron grants every permission a page asks for unless told otherwise. The
 * app needs the microphone (speaking practice) and the clipboard (Copy
 * buttons); nothing else, and nothing for any other origin.
 */
const ALLOWED_PERMISSIONS = new Set(["media", "clipboard-sanitized-write", "clipboard-read"]);
function guardPermissions() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(ALLOWED_PERMISSIONS.has(permission) && isApp(details.requestingUrl ?? ""));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) =>
    ALLOWED_PERMISSIONS.has(permission) && isApp(requestingOrigin ?? ""),
  );
}
/**
 * The system's folder or file picker, for Settings > Storage & folders (see
 * preload.cjs). Answers only the app's own pages, opens over the main window
 * so it cannot get lost behind it, and returns the chosen path or null. The
 * server still checks the path before saving it, exactly as for a typed one.
 */
function handlePickPath() {
  ipcMain.handle("waypoint:pick-path", async (event, opts) => {
    if (!isApp(event.senderFrame?.url ?? "")) return null;
    const kind = opts?.kind === "docx" ? "docx" : "folder";
    const title = typeof opts?.title === "string" ? opts.title.slice(0, 200) : undefined;
    let defaultPath = typeof opts?.defaultPath === "string" ? opts.defaultPath.slice(0, 1000) : undefined;
    // A folder that does not exist yet (a backup folder before the first
    // backup) makes some pickers open nowhere useful - start at its parent.
    while (defaultPath && !fs.existsSync(defaultPath) && path.dirname(defaultPath) !== defaultPath) {
      defaultPath = path.dirname(defaultPath);
    }
    const options =
      kind === "folder"
        ? { title, defaultPath, properties: ["openDirectory", "createDirectory", "promptToCreate"] }
        : { title, defaultPath, properties: ["openFile"], filters: [{ name: "Word document", extensions: ["docx"] }] };
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
}

let quitting = false;

function startServer({ port, databaseUrl }) {
  const serverJs = path.join(WEB_DIR, "server.js");
  if (!fs.existsSync(serverJs)) {
    throw new Error(
      app.isPackaged
        ? `The app is incomplete - ${serverJs} is missing. Reinstall it.`
        : `No built web app at ${WEB_DIR}. Run "npm run prepare:web" in desktop/ first.`,
    );
  }
  const out = fs.createWriteStream(path.join(LOG_DIR, "server.log"), { flags: "a" });
  out.write(`\n===== ${new Date().toISOString()} starting on port ${port}\n`);

  const env = {
    ...process.env,
    // Electron's binary, run as plain Node - for the server and every script it starts.
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    DATABASE_URL: databaseUrl,
    JOBHUNTER_DESKTOP: "1",
    JOBHUNTER_HOME: DATA_HOME,
    JOBHUNTER_APP_DIR: WEB_DIR,
    JOBHUNTER_SCRIPTS_DIR: path.join(WEB_DIR, "dist", "scripts"),
    LLM_SECRET_FILE: path.join(USER_DATA, "llm-secret"),
    NEXT_TELEMETRY_DISABLED: "1",
  };
  const child = spawn(process.execPath, [serverJs], { cwd: WEB_DIR, env, windowsHide: true });
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });
  child.on("exit", (code, signal) => {
    log(`Server exited (code ${code}, signal ${signal}).`);
    server = null;
    if (!quitting) {
      dialog.showErrorBox(
        `${SHORT_NAME} stopped`,
        `The app's server stopped unexpectedly (code ${code}).\n\nDetails are in ${path.join(LOG_DIR, "server.log")}.`,
      );
      app.quit();
    }
  });
  return child;
}

/** Wait until the server answers - any HTTP status means it is up. */
async function waitForServer(url, timeoutMs = 90_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (!server) throw new Error("The app's server stopped while starting. See logs/server.log.");
    try {
      await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw new Error(`The app's server did not answer within ${timeoutMs / 1000} seconds.`);
}

/* --------------------------------------------------------------- window */

function setStatus(text) {
  log(text);
  win?.webContents.executeJavaScript(`window.setStatus && window.setStatus(${JSON.stringify(text)})`).catch(() => {});
}

/**
 * The packaged app has the logo built into it on Windows and macOS. Started with
 * `npm start` it is Electron's own program, so without this it shows Electron's
 * icon. Linux needs it either way.
 */
function windowIcon() {
  const file = (name) => path.join(DESKTOP_DIR, "resources", name);
  if (process.platform === "linux") return { icon: file("icon.png") };
  if (app.isPackaged) return {};
  if (process.platform === "darwin") app.dock?.setIcon(file("icon-mac.png"));
  return process.platform === "win32" ? { icon: file("icon.ico") } : {};
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: SHORT_NAME,
    backgroundColor: "#0b0d10",
    autoHideMenuBar: true,
    ...windowIcon(),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
      // The native folder picker for Settings > Storage & folders, and nothing else.
      preload: path.join(HERE, "preload.cjs"),
    },
  });
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => (win = null));

  // Anything that is not the app itself opens in the user's browser. The app
  // is matched on its exact ORIGIN: a prefix test let
  // "http://127.0.0.1:37371@evil.example/" through as the app (security
  // review, 2026-11-21), and a scraped job link can be anything. A link the app
  // opens in a new tab opens in this window instead - a second window would
  // have none of these guards.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isApp(url)) win.loadURL(url);
    else if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (isApp(url) || url === LOADING_URL) return;
    e.preventDefault();
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
  });

  win.loadFile(LOADING_FILE);
}

function buildMenu() {
  const template = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "Open data folder", click: () => shell.openPath(DATA_HOME) },
        { label: "Open logs folder", click: () => shell.openPath(LOG_DIR) },
        { type: "separator" },
        process.platform === "darwin" ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { label: "Home", accelerator: "CmdOrCtrl+Shift+H", click: () => appUrl && win?.loadURL(appUrl) },
        { label: "Back", accelerator: "Alt+Left", click: () => win?.webContents.navigationHistory.goBack() },
        { label: "Forward", accelerator: "Alt+Right", click: () => win?.webContents.navigationHistory.goForward() },
        { role: "reload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* -------------------------------------------------------------- startup */

async function boot() {
  log(`${APP_FOLDER} ${app.getVersion()} starting. Data: ${USER_DATA}`);
  const state = readState();

  setStatus("Starting the database...");
  const root = pgRoot({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, desktopDir: DESKTOP_DIR });
  db = await startPostgres({ root, dataDir: path.join(USER_DATA, "postgres"), state, saveState, log });

  setStatus("Checking the database is up to date...");
  const conn = { host: "127.0.0.1", port: db.port, user: DB_USER, password: db.password, database: DB_NAME };
  await ensureDatabase(conn);
  const applied = await migrate({ connection: conn, migrationsDir: path.join(WEB_DIR, "prisma", "migrations"), log });
  if (applied.length) log(`Applied ${applied.length} database update(s): ${applied.join(", ")}`);

  setStatus(`Starting ${SHORT_NAME}...`);
  let port = await choosePort(state.webPort || 37371);
  if (port === RESERVED_PORT) port = await choosePort(0);
  if (state.webPort !== port) saveState({ ...state, webPort: port });
  const databaseUrl =
    `postgresql://${DB_USER}:${encodeURIComponent(db.password)}@127.0.0.1:${db.port}/${DB_NAME}` +
    `?schema=public&connection_limit=10`;
  server = startServer({ port, databaseUrl });
  appUrl = `http://127.0.0.1:${port}`;
  await waitForServer(`${appUrl}/`);
  log(`Ready at ${appUrl}`);
  await win?.loadURL(`${appUrl}/`);
}

async function shutdown() {
  if (server) {
    const s = server;
    await new Promise((resolve) => {
      s.once("exit", resolve);
      s.kill();
      setTimeout(resolve, 5000);
    });
  }
  if (db) await db.stop().catch((e) => log(`Database stop failed: ${e.message}`));
  db = null;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    guardPermissions();
    handlePickPath();
    buildMenu();
    createWindow();
    try {
      await boot();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log(`Startup failed: ${e instanceof Error ? e.stack : msg}`);
      dialog.showErrorBox(`${SHORT_NAME} could not start`, `${msg}\n\nLogs: ${LOG_DIR}`);
      quitting = true;
      await shutdown();
      app.exit(1);
    }
  });

  app.on("window-all-closed", () => app.quit());

  app.on("before-quit", (e) => {
    if (quitting) return;
    quitting = true;
    e.preventDefault();
    shutdown().finally(() => {
      mainLog.end();
      app.exit(0);
    });
  });
}
