<p align="center"><img src=".github/images/logo.webp" width="200" alt="The Waypoint logo: a briefcase inside a compass"></p>

# Waypoint - Job Hunter

A free and open-source job-search command centre that runs on your own computer: every job,
application, document and contact in one place.

![The dashboard: jobs in tables for your area, the rest of your country and remote abroad, each with a fit score](.github/images/dashboard.png)

- **Dashboard and pipeline** - every job you are looking at, its fit score, status and next step. Tick jobs
  to change, archive or delete them together, or let **Tidy up** find the old, low-match and closed ones.
- **Any country** - choose where you search and the job titles to look for; a daily search collects
  adverts from the free job boards that cover your country, and you pick which ones go on your board.
- **Tailored CVs and cover letters** - built from your own Word template, so everything you send matches.
- **Network and research** - the people you are talking to, and deep dives on companies and interviews.
- **Practice** - interview and spoken-English practice decks.
- **Chat** - an AI assistant that knows your jobs and profile, with any model you choose: Anthropic,
  OpenAI, Google Gemini, OpenRouter, Groq, Mistral, or a local model through Ollama or LM Studio.
- **Backups** - one file holds everything, to any folder you choose (a synced Google Drive, OneDrive
  or Dropbox folder keeps a copy off the computer).

There is no account and no cloud: the app and its database run on your computer and answer to that
computer only. See [SECURITY.md](SECURITY.md).

## Screenshots

Every job, company and person shown here is made up.

| | |
|---|---|
| ![One job: the advert, a fit score broken into six parts, status and notes](.github/images/job.png) | ![The pipeline: applications as cards in a column per status](.github/images/pipeline.png) |
| One job, with its fit score explained | The pipeline |
| ![The network: people to follow up with, and the jobs they are linked to](.github/images/network.png) | ![Where you search: country, area, town and job titles](.github/images/where-you-search.png) |
| The people you are talking to | Where you search - any country |

## Install

Three ways, all the same app - a desktop app with the database built in, a web version in Docker,
or from source. [INSTALL.md](INSTALL.md) has the steps for each.

## Job sources and API keys

The app works with no keys at all: it reads the job boards that are open to everyone. Adding the free ones
below finds far more. Paste each key into **Settings > Sources**, press **Save and test**, and the app tells
you at once whether it works. Keys are stored encrypted on your computer and never shown again.

You can save up to ten keys for each source and choose the default. If a source refuses a key, because it was
replaced or has expired, the app moves to the next one by itself. When a key reaches its limit, the app stops, shows
*Limit reached*, and leaves the next step to you.

> **Switching keys to get past a limit is at your own risk.** Adzuna allows one account per person, and Brave forbids
> using several accounts to get past its limits. Either could close your accounts. The app warns you before you switch.

| Source | Covers | Cost | Card needed |
|---|---|---|---|
| [Adzuna](#adzuna) | Most job boards in 19 countries | Free | No |
| [Reed](#reed) | UK jobs | Free | No |
| [Brave Search](#brave-search) | The whole web, any country, for a connected agent | $5 of free credit a month, about 1,000 searches | Yes |
| [Indeed](#indeed) | Indeed, through Claude Code | Free | No |
| [Apify](#apify-linkedin-and-glassdoor) | LinkedIn, Glassdoor and other sites that block readers | $5 of free credit a month, then paid | No |

Totaljobs, CWJobs, jobs.ac.uk, graduate boards, employers' own job boards, startup boards and remote boards
need no key. Which of them are searched depends on [your country](INSTALL.md#finding-jobs).

### Adzuna

1. Open [developer.adzuna.com/signup](https://developer.adzuna.com/signup) and register. Choose **Personal job
   search** as your use of the API. It also asks for an organisation: your own name is fine.
2. Log in and open [API access details](https://developer.adzuna.com/admin/access_details).
3. Copy **both** values, the **Application ID** and the **Application key**, into Settings > Sources.

### Reed

1. Open [reed.co.uk/developers/jobseeker](https://www.reed.co.uk/developers/jobseeker) and choose to sign up for
   an **API key**.
2. Reed emails the key to you. Copy it into Settings > Sources.

### Brave Search

This one is only worth having with a [connected agent](#connect-an-agent). It finds links, not adverts, so
something has to open and read each one. It is never part of the daily search.

1. Open [api-dashboard.search.brave.com/register](https://api-dashboard.search.brave.com/register), create an
   account and confirm your email address.
2. Open **Plans** and choose the **Search** plan. Brave asks for a card, and adds $5 of free credit every month.
   The plan is prepaid: you only pay if you buy more credit.
3. Open **API Keys**, choose **Add API Key**, and copy the key into Settings > Sources.

The app stops at 900 searches a month and lets an agent use at most 100 a day, so it stays inside the free
credit. Settings > Sources shows how many are left.

### Indeed

Indeed gives no key to an app like this one. It has a connector for Claude, so Claude Code can search it for you.

1. Open [Indeed for Claude](https://claude.com/connectors/indeed), add it to your Claude account and sign in to
   Indeed.
2. Start Claude Code, signed in with the same Claude account, and type `/mcp`. Indeed is in the list.
3. [Connect Claude Code to the app](#connect-an-agent), then ask for what you want and name your country: *"Search
   Indeed in Canada for junior developer jobs in Toronto, and add the good ones to waypoint"*.

### Apify (LinkedIn and Glassdoor)

LinkedIn and Glassdoor block ordinary readers. [Apify](https://apify.com) is a paid service that reads them, and
it connects to your agent, not to the app. Their own terms do not allow automated collection, so that choice is
yours. The free way always works: save the job's page as a PDF and upload it to the job.

1. Make a free account at [console.apify.com/sign-up](https://console.apify.com/sign-up).
2. In a terminal, run `claude mcp add --transport http apify https://mcp.apify.com`.
3. Start Claude Code, type `/mcp`, choose **apify** and sign in.
4. Each run uses some of your credit, so ask it to tell you the price before it starts one.

### Connect an agent

Claude Code, Codex and Gemini CLI can read your collected adverts, score them against your CV and put the good ones
on your board. Open **Settings > Agents**, choose **Read and write**, and run the one line it shows you. Then ask:
*"Use waypoint to go through my collected adverts and add the good ones"*.

### AI models

The **Chat** tab and **Ask AI** need a model, which is a separate key. Add one under **Settings > AI models**; that
page links to where each provider gives you a key. A model on your own computer through Ollama or LM Studio needs none.

## Licence

[MIT](LICENSE)
