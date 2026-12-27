# Installing Waypoint - Job Hunter

There are three ways to run Waypoint. They hold the same app; pick the one that suits you.

| | Best for | You need |
|---|---|---|
| [**Desktop app**](#1-the-desktop-app) | Most people | Nothing else - the database is built in |
| [**Web version in Docker**](#2-the-web-version-in-docker) | A home server, or if you already use Docker | Docker |
| [**From source**](#3-from-source-for-developers) | Changing the code | Node.js 22 and Docker |

Your data moves freely between them: **Settings > Backup & restore** downloads everything as one
`.jhbackup` file, and any version imports it. Only import backups you made yourself, because a
backup brings its files with it.

The first time it opens, Waypoint asks a few questions: your name, the country and area you want to
work in, the job titles to look for, and your CV. It takes about three minutes, every step can be
skipped, and every answer can be changed later under **Settings**.

---

## 1. The desktop app

Download the file for your computer from the **Releases** page of this repository.

| Computer | File | How to install |
|---|---|---|
| Windows 10 or 11 | `Waypoint-Job-Hunter-Setup-<version>-win-x64.exe` | Run it. It installs for your user only, no administrator needed |
| Windows, without installing | `Waypoint-Job-Hunter-Portable-<version>-win-x64.zip` | Unzip it anywhere (a USB stick works), open the `Waypoint - Job Hunter` folder, run `Waypoint - Job Hunter.exe` |
| Mac with Apple Silicon (M1 or later) | `Waypoint-Job-Hunter-<version>-mac-arm64.dmg` | Open it and drag Waypoint - Job Hunter to Applications |
| Mac with an Intel processor | `Waypoint-Job-Hunter-<version>-mac-x64.dmg` | The same |
| Linux, any distribution | `Waypoint-Job-Hunter-<version>-linux-x86_64.AppImage` | Make it executable (`chmod +x`), then run it |
| Debian, Ubuntu, Mint | `Waypoint-Job-Hunter-<version>-linux-amd64.deb` | `sudo apt install ./Waypoint-Job-Hunter-<version>-linux-amd64.deb` |

**The first launch warns you,** because the app is not code-signed yet:

- **Windows:** *Windows protected your PC* - click **More info**, then **Run anyway**.
- **macOS:** the app is blocked the first time. Open **System Settings > Privacy & Security**, scroll
  down to the message about Waypoint - Job Hunter and click **Open Anyway**. (Or, in Terminal:
  `xattr -cr "/Applications/Waypoint - Job Hunter.app"`.)

The first start takes about ten seconds while it creates its database; after that it opens in a
couple of seconds.

**Where your data is kept**

| Version | Folder |
|---|---|
| Windows installer | `%APPDATA%\Waypoint - Job Hunter` |
| Windows portable | `Waypoint Data`, inside the unzipped folder, next to `Waypoint - Job Hunter.exe` |
| macOS | `~/Library/Application Support/Waypoint - Job Hunter` |
| Linux | `~/.config/Waypoint - Job Hunter` |

The app was called **Job Hunter** before. If you installed it under that name, it keeps using the
folder it already has (`%APPDATA%\Job Hunter`, and so on), so nothing moves and nothing is lost.

The menu has **Open data folder** and **Open logs folder**. Uninstalling the app does not delete
your data. Backups go to `home/data/backups` inside that folder until you choose another one
under **Settings > Storage & folders** (press **Browse...** or paste a path). A folder that Google
Drive, OneDrive or Dropbox syncs keeps a copy off the computer.

**Updating:** install the new version over the old one. The database is updated automatically the
first time it starts. With the portable zip, unzip the new version and copy the old
`Waypoint Data` folder into it, in place of the empty one it comes with. (From a Job Hunter portable
zip, copy its `Job Hunter Data` folder in beside `Waypoint Data`; the app finds it.)

---

## 2. The web version in Docker

You need Docker: [Docker Desktop](https://www.docker.com/products/docker-desktop/) on Windows and
macOS, or Docker Engine with the Compose plugin on Linux.

```bash
git clone https://github.com/nimna29/waypoint-job-hunter.git
cd waypoint-job-hunter
docker compose up -d
```

The first run builds the app, which takes a few minutes. Then open
**<http://localhost:37372>**.

**Or skip the build** and use the published image (each release is on GitHub Container Registry,
for `amd64` and `arm64`):

```bash
WAYPOINT_IMAGE=ghcr.io/nimna29/waypoint-job-hunter:latest docker compose up -d --no-build
```

| To | Run |
|---|---|
| Stop it | `docker compose stop` |
| Start it again | `docker compose start` (it also starts with Docker by itself) |
| Update to a new version | `git pull`, then `docker compose up -d --build` - or, with the published image, `docker compose pull app` then the `up` line above |
| See what it is doing | `docker compose logs -f app` |
| Use another port | `JOBHUNTER_PORT=8080 docker compose up -d` |
| Use your time zone | `TZ=Europe/Paris docker compose up -d` (the default is `Europe/London`; it sets the times shown and when the daily harvest runs) |

The Docker version does everything the desktop app does except start a coding agent from the Chat
tab: no agent CLI is installed in the image. Connecting your own Claude Code, Codex or Gemini CLI to
it over MCP (**Settings > Agents**) does work.

**Your data** is in two Docker volumes: `waypoint_pgdata` (the database) and `waypoint_data`
(uploads, generated CVs and letters, backups and settings). `docker compose down` keeps them.
**`docker compose down -v` deletes them, and with them everything you have saved.** Take a backup
first under **Settings > Backup & restore**.

> **There is no login.** Anyone who can open the page can read and change everything in it. That
> is why `docker-compose.yml` publishes the app and the database on `127.0.0.1` only, so they are
> reachable from this computer and not from your network. Do not change that unless something in
> front of the app asks for a password, such as a reverse proxy with authentication or a VPN. The
> app also answers only to `localhost` by name: behind a proxy, set `JOBHUNTER_ALLOWED_HOSTS` on the
> `app` service to the proxy's host name. More in [SECURITY.md](SECURITY.md).

---

## 3. From source (for developers)

You need **Node.js 22** and **Docker** (for the database).

```bash
git clone https://github.com/nimna29/waypoint-job-hunter.git
cd waypoint-job-hunter
docker compose up -d postgres        # the database only, on 127.0.0.1:5434

cd web
cp .env.example .env                 # the defaults work as they are
npm ci
npm run db:deploy                    # create the tables
npm run dev                          # http://localhost:37370
```

A schema change is `npm run db:migrate -- --name <what-changed>`, which writes a migration under
`web/prisma/migrations/`. Every other install, the desktop app and Docker included, applies it on
its next start.

**Building the desktop app:**

```bash
cd desktop
npm ci
npm run prepare:web      # build the web app for the desktop (about a minute)
npm start                # run it from the checkout
npm run dist:win         # or dist:mac, dist:linux - installers in desktop/dist/
```

Each installer has to be built on its own operating system. The **Desktop builds** workflow in
`.github/workflows/desktop.yml` builds all of them on GitHub: run it from the Actions tab, or push
a version tag (`git tag v1.0.0 && git push --tags`) to get a draft release with every file
attached.

**Building the Docker image** without Compose: `docker build -t waypoint-job-hunter .` from the repository
root. Only the files allowed by `.dockerignore` are sent to the build.

---

## Finding jobs

Waypoint works for a job search in **any country**: choose yours under **Settings > Where you
search**. What it can search by itself depends on the country:

| Country | The daily search covers |
|---|---|
| United Kingdom | Reed, Adzuna, Totaljobs, CWJobs, jobs.ac.uk, graduate boards, employers' own job boards, startup and remote boards |
| Australia, Austria, Belgium, Brazil, Canada, France, Germany, India, Italy, Mexico, Netherlands, New Zealand, Poland, Singapore, South Africa, Spain, Switzerland, United States | Adzuna, startup and remote boards |
| Anywhere else | Startup and remote boards only. Paste a job's link to add it, or let a connected agent search the local sites |

### Connect your job sources

Most sources need nothing. These do, and each is optional:

| Source | What it adds | What you do |
|---|---|---|
| Adzuna | The daily search, in 19 countries | Paste a free key into **Settings > Sources** |
| Reed | The daily search, UK | Paste a free key into **Settings > Sources** |
| Brave Search | Web search for a connected agent, any country | Paste a key into **Settings > Sources**. Free monthly credit, but Brave asks for a card |
| Indeed | Indeed, searched by Claude Code | Add the Indeed connector to your Claude account |
| Apify | LinkedIn, Glassdoor and other sites that block readers | Connect an Apify account to your agent. Can cost money |

**[How to get each key](README.md#job-sources-and-api-keys)** is in the README, step by step. Turn the daily
search on under **Settings > Sources** too.

What the daily search finds is listed under **Collected adverts**, a button at the top of the
dashboard: read one, add it to your board, or hide it. To have them read, scored and added for you,
connect a coding agent (Claude Code, Codex or Gemini CLI) under **Settings > Agents** and ask it for
a job search.

The main side of the board is built around software, data, security and IT work. **Other jobs** is a
second side for warehouse, retail, kitchen, production and similar work.

---

## AI features

The **Chat** tab and **Ask AI** on a job work with any model: an API key from Anthropic, OpenAI,
Google Gemini, OpenRouter, Groq or Mistral, any OpenAI-compatible server, or a model running on your
own computer through Ollama or LM Studio. Add one under **Settings > AI models**.

API keys, for AI models and job sources alike, are stored encrypted. The key that decrypts them stays in
your data folder and is never included in a backup, so after moving to another computer you enter your
API keys again.

When the app runs in Docker and the model runs on the same computer, use
`http://host.docker.internal:11434` for Ollama (or `:1234` for LM Studio) instead of
`127.0.0.1`, because inside the container `127.0.0.1` is the container itself. That works as it is
with Docker Desktop on Windows and macOS. On Linux, also add
`extra_hosts: ["host.docker.internal:host-gateway"]` to the `app` service in `docker-compose.yml`,
and start Ollama with `OLLAMA_HOST=0.0.0.0` so it listens beyond loopback - then make sure your
firewall keeps port 11434 away from the rest of the network.
