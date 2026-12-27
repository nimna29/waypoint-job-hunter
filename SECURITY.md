# Security

Waypoint - Job Hunter is a single-user app that runs on your own computer. This page explains what it protects,
what it assumes, and how to report a problem.

## The model: this computer only

**There is no login.** Instead, the app makes sure that nothing but this computer can use it:

- **Every way of running it listens on `127.0.0.1` only.** That covers the dev server, the desktop app
  and Docker, whose `docker-compose.yml` publishes both the app and the database on `127.0.0.1`.
- **Requests for any other host name are refused.** The server only answers to `localhost`,
  `127.0.0.1` and `[::1]`, which blocks DNS-rebinding attacks from web pages
  (`web/src/lib/request-guard.ts`).
- **Changes requested by another website are refused.** A browser will send a request from any open
  tab, so anything other than a read must come from the app's own pages (`Sec-Fetch-Site` and
  `Origin`). Requests from scripts on this computer, which send neither header, are allowed.
- **No other site may frame the app** (`X-Frame-Options: DENY`), and the browser is told never to
  guess a file type (`nosniff`).

If you want the app on a network, put it behind something that authenticates, such as a reverse
proxy with a login or a VPN. Then list the proxy's host name in `JOBHUNTER_ALLOWED_HOSTS`
(comma-separated). Never publish the port on `0.0.0.0` on its own.

## Your data and keys

- **AI and job source API keys are encrypted at rest** (AES-256-GCM). The key that decrypts them is in your data
  folder (`.llm-secret`) or in `LLM_SECRET_KEY`. It is never sent to the browser and never included
  in a backup. A connection may also read its key from an environment variable, but only one whose
  name ends in `_KEY` or `_TOKEN`. A stored key is never sent to a server other than the one it
  was saved for.
- **What a connected agent can do through the app is limited** (Settings > Agents, off by default). Nothing
  can be deleted, and the app opens a web page for an agent only when the app found that page itself: a
  collected advert, or a result of a search through the app. So an advert cannot use the app to send your
  details to an address of its own. An agent's own tools, outside the app, follow the agent's own settings.
- **Backups are trusted completely.** A `.jhbackup` file restores your files into your data folder,
  so **only import backups you made yourself.** Paths inside a backup cannot climb out of the data
  folder.
- **Uploaded files are shown inline only for safe types** (PDF, images, plain text, Word). Anything
  else downloads.

## The desktop app

- **The window is locked down:** the renderer runs sandboxed with context isolation and no Node.js.
  Navigation is limited to the app's own origin, and links elsewhere open in your browser.
- **Permissions are limited:** only the microphone (for speaking practice) and the clipboard are
  granted, and only to the app itself.
- **The built-in Postgres listens on `127.0.0.1`,** with a random password stored in your app data.

The installers are not code-signed yet, so Windows and macOS warn on first launch (see
[INSTALL.md](INSTALL.md)).

## Reporting a vulnerability

Please report security issues privately, through this repository's **Security** tab ("Report a
vulnerability"), rather than in a public issue. Include the version, how you run the app (desktop,
Docker or source) and the steps to reproduce.
