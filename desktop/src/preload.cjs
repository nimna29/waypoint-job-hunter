/**
 * The one thing the desktop window adds to the web app: the system's own
 * folder and file picker, for Settings > Storage & folders. Added 2026-11-22.
 * Their words: "selecting the path by navigating you know would be easy".
 *
 * A browser never hands a page a full path, so the web app shows its own
 * folder browser there; when `window.waypointDesktop` exists it uses this
 * instead. CommonJS because a sandboxed preload cannot be an ES module.
 *
 * Only a picker is exposed - no file system, no Node. main.js answers only a
 * page on the app's own origin, and the page gets back a path the user chose
 * (or null), which it then sends to the server like a typed one, so the same
 * checks run either way.
 */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("waypointDesktop", {
  /** @param {{ kind: "folder" | "docx", title?: string, defaultPath?: string }} opts */
  pickPath: (opts) => ipcRenderer.invoke("waypoint:pick-path", opts),
});
