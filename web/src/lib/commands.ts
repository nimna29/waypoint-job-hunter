/**
 * The command catalogue behind /commands.
 *
 * The request, 2026-09-10: *"I couldn't find all of these commands so can you add
 * those into the app with a description so when I need I can use them."*
 *
 * Every one of these lived only in CLAUDE.md and in package.json, which are the
 * two places they do not read while they are working - CLAUDE.md is written for
 * this session, and package.json lists the scripts without saying what any of
 * them is for. So the same list is here, in the app, with the part that was
 * always missing: what it does, when to reach for it, and what it costs.
 *
 * This file is the only source of truth for the page. Adding a script to
 * package.json does NOT add it here - add it below at the same time, or it
 * stays invisible, which is the exact problem this page exists to fix.
 */

/** The flags worth knowing. Not every flag a script accepts - the useful ones. */
export type CommandFlag = {
  flag: string;
  what: string;
};

export type Command = {
  /** The command exactly as it is typed, minus the `cd web`. */
  run: string;
  /** One line. What it does, in their words rather than in script names. */
  what: string;
  /** When to reach for it. Optional - the obvious ones do not need it. */
  when?: string;
  flags?: CommandFlag[];
  /** Anything that could cost them money, data or a working session. */
  warning?: string;
  /** Spends real money past a free allowance. Renders a badge. */
  paid?: boolean;
  /** The one or two in each group they will want most often. */
  common?: boolean;
  /** Extra search terms that are not already in `run` or `what`. */
  keywords?: string;
};

export type CommandGroup = {
  id: string;
  title: string;
  blurb: string;
  /** A lucide icon name, resolved through `commandIcon()` in the page. */
  icon: string;
  commands: Command[];
};

export const COMMAND_GROUPS: CommandGroup[] = [
  {
    id: "app",
    title: "Running the app",
    blurb:
      "This site. It runs on port 37370 and it is yours - Claude Code asks before it touches that port.",
    icon: "monitor",
    commands: [
      {
        run: "npm run dev",
        what: "Start this website on http://localhost:37370.",
        when: "First thing, every session. Keep it in its own terminal so you can watch the output.",
        common: true,
        keywords: "start server localhost 37370 launch",
      },
      {
        run: "npm run build:check",
        what: "Check that the app still builds, without disturbing the dev server you have running.",
        when: "After a code change, to prove nothing is broken.",
        warning:
          "Never run plain `npm run build` while the dev server is up. It overwrites the folder the site is being served from and the whole page loses its styling.",
        keywords: "compile typescript verify safe",
      },
      {
        run: "npm run build:scripts",
        what:
          "Bundle every script into plain JavaScript in web/dist/scripts, which is how the packaged desktop app runs them.",
        when: "Before packaging the app. Add --check to run the vault script from the bundle and prove it works.",
        keywords: "bundle esbuild package desktop scripts dist",
      },
      {
        run: "npm run lint",
        what: "Check the code style across the app.",
      },
    ],
  },

  {
    id: "certifications",
    title: "Certifications",
    blurb:
      "The two-year plan on the Certs tab. The plan lives in content/certifications; your status, dates, notes and what you paid live in the database and are never overwritten by a re-seed.",
    icon: "graduation",
    commands: [
      {
        run: "npm run cert:seed",
        what: "Load or refresh the certification plan from the content files into the Certs tab.",
        when: "After a certificate has been added or reworded in content/certifications. Nothing changes in the tab until this has run.",
        common: true,
        flags: [
          { flag: "--dry-run", what: "Show what would change and write nothing." },
          { flag: "--track FREE", what: "Only one track - FREE, IT_SUPPORT, SOFTWARE_CLOUD, AI_DATA, CYBER." },
        ],
        keywords: "certificates exams plan refresh reload catalogue",
      },
      {
        run: "npm run cert:demand",
        what: "Count which certificates UK employers actually ask for, across every advert this app holds.",
        when: "After a search sweep. It reads your own jobs plus every harvested description in data/sources, and writes the counts onto each certificate.",
        common: true,
        flags: [
          { flag: "--report-only", what: "Print the table and write nothing." },
          { flag: "--db-only", what: "Only your own board, ignoring the harvested files." },
          { flag: "--top 30", what: "How many rows to print." },
        ],
        keywords: "demand employers ask counts market evidence security+ itil scan",
      },
      {
        run: "npm run cert:set -- --match \"Security+\" --status STUDYING --target 2026-11-30",
        what: "Update where you are with one certificate - status, target date, exam date, what you paid, hours studied.",
        when: "When you book an exam or finish one. You can also do all of it on the certificate page itself.",
        flags: [
          { flag: "--list", what: "Every certificate with its slug and status." },
          { flag: "--slug <slug>", what: "Pick it exactly rather than by a search." },
          { flag: "--booked <date> --paid <pounds>", what: "Exam booked, and what it actually cost." },
          { flag: "--notes-file <path>", what: "Append study notes. Appends by default; --replace needs --force." },
          { flag: "--dry-run", what: "Say what would change and write nothing." },
        ],
        keywords: "status booked passed studying notes exam date cost",
      },
    ],
  },
  {
    id: "practice",
    title: "Speaking practice",
    blurb:
      "The Interviews and English tabs. The cards live in files, so one can be reworded without losing the record of the practice you have already done on it.",
    icon: "mic",
    commands: [
      {
        run: "npm run practice:seed",
        what: "Load or refresh the practice decks from the content files into the app.",
        when: "After any card has been written or reworded. Nothing changes in the two tabs until this has run.",
        common: true,
        flags: [
          { flag: "--dry-run", what: "Show what would change and write nothing." },
          { flag: "--deck <slug>", what: "Only one deck, for example 01-answer-shapes." },
        ],
        keywords: "cards decks content refresh interviews english reload",
      },
      {
        run: "npm run practice:add -- --job <id> --file ../applications/<slug>/interview-prep.json",
        what: "Attach a set of interview questions to one specific job.",
        when:
          "Before an interview with a named employer. It appears as an Interview prep panel on that job page and drills in the same runner as everything else.",
        flags: [
          { flag: "--match <text>", what: "Find the job by name instead of pasting an id." },
          { flag: "--prompt / --answer", what: "Add a single card straight from the command line." },
        ],
        keywords: "job specific employer questions prep rehearse",
      },
      {
        run: "npm run practice:link -- --job <id> --deck phone-and-video-screens",
        what:
          "Put a whole practice deck on a job's page - the same as Link to a job on the deck - and pin or unpin a deck.",
        when:
          "Before a screen, to put the standing decks it will need (Phone screens, The awkward ones) on that job, or to pin the interview's own deck to the top of the tab. In the app, the buttons on each deck do the same.",
        flags: [
          { flag: "--deck <slug or title>", what: "The deck, by its slug or a piece of its title that picks exactly one." },
          { flag: "--pin / --unpin", what: "Pin keeps the deck at the top of the Interviews or English tab. No --job needed." },
          { flag: "--unlink", what: "Take the deck off the job. The deck and its practice history stay." },
          { flag: "--list", what: "Every deck on the job - written for it or linked." },
          { flag: "--dry-run", what: "See it before it is written." },
        ],
        keywords: "link pin deck job page interview prep standing decks",
      },
    ],
  },

  {
    id: "search",
    title: "Finding jobs",
    blurb:
      "Claude Code runs these during a search sweep: your own area first, then the rest of your country, then remote abroad. The presets are for the UK - the daily harvest builds its own searches from Settings - Where you search.",
    icon: "search",
    commands: [
      {
        run: "npm run search:harvest",
        what:
          "Run every FREE source that covers your country one after another, for the job titles in Settings - Where you search, IT and Other, and list what they find under Collected adverts. Nothing reaches the board until you add it there, or Claude scores and imports it.",
        when:
          "It runs on its own once scheduled - Settings - Sources has the schedule and a Run now button, so you rarely need this. When you then say \"start job search\", Claude starts from these files instead of searching again.",
        common: true,
        flags: [
          { flag: "--status", what: "What the last harvest did, step by step, and how long ago." },
          { flag: "--only it", what: "One side only (it or other)." },
          { flag: "--dry-run", what: "List the steps without running any." },
          { flag: "--step search:boards", what: "Run one step only - a quick check that the harvest works." },
        ],
        keywords: "harvest daily automatic schedule collect sweep free sources",
      },
      {
        run: "npm run search:harvest:schedule",
        what: "Schedule the harvest to run every day at 19:00 as a Windows task. If the PC is off then, it runs when you next log on. Settings - Sources does the same with a button.",
        warning: "It runs under your account while you are logged on. It never uses Brave, Apify or port 37370.",
        flags: [
          { flag: "-- -At 09:30", what: "A different time of day." },
          { flag: "-- -Status", what: "Is it scheduled, and when did it last run." },
          { flag: "-- -Remove", what: "Stop it. Nothing runs on its own after this." },
        ],
        keywords: "schedule task scheduler daily automatic harvest",
      },
      {
        run: "npm run search:reed -- --preset scotland",
        what: "Search Reed across Scotland. The best structured data of any source, and free.",
        common: true,
        flags: [{ flag: "--preset uk", what: "Widen to the whole UK." }],
      },
      {
        run: "npm run search:adzuna -- --preset scotland",
        what: "Search Adzuna across Scotland. The widest net, free, 250 calls a day.",
        flags: [
          { flag: "--preset uk", what: "Widen to the whole UK." },
          { flag: "--country us --what \"junior developer\" --where Texas --distance 0", what: "Your own search, in any of the 19 countries Adzuna covers. --where can be left out for the whole country." },
          { flag: "--no-senior", what: "Leave out titles that say senior, lead, manager and the like." },
        ],
      },
      {
        run: "npm run search:brave -- --preset scotland-entry",
        what: "Discover job links that Reed and Adzuna never list, by searching the web itself. The results file goes in data/tmp and is deleted after a day, because Brave's terms do not allow keeping it.",
        paid: true,
        warning:
          "Uses your free monthly credit. Capped at 900 requests a month per key and 60 per run, and the cap is never raised without asking you. It stops at the limit. A second key, BRAVE_API_KEY_2, is used only when Brave refuses the first or you add --key 2: using a second account to get past the limit is against Brave's terms, so that is at your own risk.",
        flags: [
          { flag: "--dry-run", what: "See what it would spend before it spends it." },
          { flag: "--query \"junior developer Toronto\" --country CA", what: "Your own search, in any country." },
          { flag: "--status", what: "How much of each key's monthly allowance is left." },
          { flag: "--key 2", what: "Use only the second key - to test it, or to save the first." },
        ],
      },
      {
        run: "npm run search:reed -- --preset other-tayside",
        what:
          "Search for the Other jobs side - warehouse, production, CNC, lathe and hydraulic hose work within 25 miles of Dundee.",
        when:
          "When the dashboard switch is on Other jobs and you want a fresh list. Ask Claude Code for an Other jobs search and it runs all of these, scores them and puts them on that side of the board.",
        flags: [
          { flag: "--preset other-scotland", what: "The same titles across all of Scotland." },
          { flag: "--preset other-trades-uk", what: "The whole UK, skilled trades only - CNC, lathe, hydraulic hose." },
        ],
        keywords: "other backup warehouse cnc lathe hydraulic workshop production factory",
      },
      {
        run: "npm run search:adzuna -- --preset other-tayside",
        what: "The Other jobs search on Adzuna. Every category, matched on the job title only, so the results stay on topic.",
        flags: [
          { flag: "--preset other-scotland", what: "All of Scotland." },
          { flag: "--preset other-trades-uk", what: "The whole UK, skilled trades only." },
        ],
        keywords: "other backup warehouse cnc lathe hydraulic workshop production factory",
      },
      {
        run: "npm run search:brave -- --preset other-tayside",
        what: "Find Other jobs links on LinkedIn, s1jobs, Indeed and CV-Library around Dundee, Perth, Fife and Angus.",
        paid: true,
        warning: "24 requests from the same monthly Brave allowance as the IT searches. Check --status first.",
        keywords: "other backup warehouse cnc lathe hydraulic workshop",
      },
      {
        run: "npm run search:boards",
        what: "Search the remote job boards, keeping only adverts open to someone in your country. No API key needed.",
        flags: [{ flag: "--home US", what: "The country you work from, as a two-letter code. The UK when left out." }],
      },
      {
        run: "npm run search:gradcracker",
        what:
          "Read Gradcracker's graduate jobs and placements in Scotland, keep the computing, cyber, data and IT ones, and read each advert in full. Free, no key.",
        when:
          "Graduate schemes that some employers post nowhere else. Every job's clearance, residency, students-only and sponsorship lines are quoted in its notes, so read those before scoring.",
        warning:
          "Gradcracker sits behind Cloudflare. Reading about seventy pages quickly earned a bot challenge on 2026-09-30, so the script reads slowly and stops the moment it sees one.",
        flags: [
          { flag: "--preset uk", what: "The whole UK. Also dundee, edinburgh, glasgow, aberdeen." },
          { flag: "--kind graduate", what: "Graduate jobs only - placements are nearly always for current students." },
          { flag: "--delay 5000", what: "Wait longer between job pages, after a challenge." },
          { flag: "--no-details", what: "Listings only, no job pages read." },
        ],
        keywords: "graduate scheme placement internship gradcracker stem",
      },
      {
        run: "npm run search:myjobscotland",
        what:
          "Search myjobscotland - every Scottish council, college and university, Police Scotland, the Fire and Rescue Service and many charities - keep the IT jobs, and read each advert in full. Free, no key.",
        when:
          "Every sweep. Council and college IT posts (MIS, ICT officer, 1st line, data analyst) rarely reach Reed or Adzuna. The volume is small - the whole IT category held 19 live jobs on 2 October 2026 - so it is quick.",
        warning:
          "Council IT and field roles often ask for a driving licence in one line halfway down the advert, and Modern Apprenticeship posts are funded apprenticeships. Both are quoted in each job's notes - read them before scoring.",
        flags: [
          { flag: "--preset other-tayside", what: "The Other side: stores, depots, workshops and production within 20 miles of Dundee. Also other-scotland." },
          { flag: "--label mine --keyword \"data analyst\" --place Leeds --radius 20", what: "Your own search instead of a preset. The label names the file it writes." },
          { flag: "--keyword \"data analyst\"", what: "An extra keyword pass on top of the preset. Repeatable." },
          { flag: "--days 30", what: "A wider window. Councils keep adverts open for weeks; the default is 14 days." },
          { flag: "--no-details", what: "Job cards only, no adverts read." },
        ],
        keywords: "myjobscotland council public sector college university police scotland local government",
      },
      {
        run: "npm run search:totaljobs",
        what:
          "Search Totaljobs across Scotland on ten IT keywords, keep the entry-level IT jobs, and read each advert in full - salary and closing date included. Free, no key.",
        when:
          "Every sweep. Mostly agency adverts and mid-size employers that Reed's API never returns. It overlaps Adzuna, so expect some jobs already on the board.",
        warning:
          "Training providers advertise courses here as if they were jobs (\"Trainee Software Developer - no experience needed ... fees apply\"). The script drops them, but if one slips through, it is a course, not a job.",
        flags: [
          { flag: "--preset uk", what: "Entry-level titles across the whole UK." },
          { flag: "--preset other-tayside", what: "The Other side: warehouse, production, machine and workshop work within 20 miles of Dundee. Also other-scotland." },
          { flag: "--label mine --keyword \"data analyst\" --place Leeds --radius 20", what: "Your own search instead of a preset. The label names the file it writes." },
          { flag: "--keyword \"data analyst\"", what: "An extra keyword pass on top of the preset. Repeatable." },
          { flag: "--dry-run", what: "List what would be kept without opening any advert." },
        ],
        keywords: "totaljobs agency recruiter commercial board",
      },
      {
        run: "npm run search:cwjobs",
        what:
          "Search CWJobs - Totaljobs' IT-only sister board - across Scotland, keep the entry-level IT jobs, and read each advert in full. Free, no key.",
        when: "Every sweep, alongside Totaljobs. Many agency IT adverts appear on both, so expect overlap.",
        flags: [
          { flag: "--preset uk", what: "Entry-level titles across the whole UK." },
          { flag: "--dry-run", what: "List what would be kept without opening any advert." },
        ],
        keywords: "cwjobs computer weekly it jobs agency board stepstone",
      },
      {
        run: "npm run search:goodmoves",
        what:
          "Read every live vacancy on goodmoves - Scottish charities, housing associations and social enterprises - keep the IT ones, and read each advert in full. Free, no key.",
        when:
          "Every sweep; it takes under a minute. The IT yield is small (none at entry level in the fortnight to 6 October 2026), but posts here rarely appear anywhere else.",
        flags: [
          { flag: "--preset other-tayside", what: "The Other side: charity stores, reuse workshops and warehouses in Tayside and Fife. Also other-scotland." },
          { flag: "--days 30", what: "A wider window than the default 14 days." },
          { flag: "--dry-run", what: "List what would be kept without opening any advert." },
        ],
        keywords: "goodmoves scvo charity third sector voluntary housing association",
      },
      {
        run: "npm run search:grb",
        what:
          "Read the graduate jobs posted on GRB (Graduate Recruitment Bureau) in the last 14 days - graduate schemes, experienced-graduate roles and graduate internships across the UK - keep the IT ones, and read each advert in full. Free, no key.",
        when:
          "Every sweep, with the UK-wide sources; the daily harvest runs it. Expect England and Wales, not Scotland - none of its 64 jobs in the fortnight to 8 October 2026 were Scottish.",
        flags: [
          { flag: "--preset scotland", what: "Scotland only. Usually empty." },
          { flag: "--days 30", what: "A wider window than the default 14 days." },
          { flag: "--dry-run", what: "List what would be kept without opening any advert." },
        ],
        keywords: "grb graduate recruitment bureau graduate schemes internships agency renishaw",
      },
      {
        run: "npm run search:jobsac",
        what:
          "Read jobs.ac.uk - the board every UK university advertises on - across Computer Sciences, IT Services and Web Design & Development, keep the posts from the last 14 days that are not PhD studentships, postdocs, lecturing or senior posts, and read each advert in full. Free, no key.",
        when:
          "Every sweep; the daily harvest runs both presets. University IT support, research software engineer and research assistant posts live here. On 14 October 2026 Scotland had 13 posts in the fortnight (2 kept) and the whole UK 179 (67 kept).",
        flags: [
          { flag: "--preset uk", what: "The whole UK rather than Scotland only." },
          { flag: "--days 30", what: "A wider window than the default 14 days." },
          { flag: "--keep-senior", what: "Keep senior, lead and manager titles." },
          { flag: "--dry-run", what: "List what would be kept without opening any advert." },
        ],
        keywords: "jobs.ac.uk jobsac university universities academic research software engineer research assistant college it services",
      },
      {
        run: "npm run search:workday",
        what:
          "Read the careers sites of employers that run on Workday - the jobs they list on their own site and nowhere else. Free, no key.",
        when:
          "Baillie Gifford, Lloyds, abrdn, FNZ, State Street, Morgan Stanley, BlackRock, Motorola Solutions, Accenture and Diageo are set up, the big ones narrowed to their Scottish offices. Add an employer by copying the myworkdayjobs.com address its careers page lands on into SITES in the script.",
        flags: [
          { flag: "--preset bailliegifford", what: "One employer (also lloyds, abrdn, fnz, motorola, blackrock...)." },
          { flag: "--site <workday url>", what: "Any Workday careers site, once." },
          { flag: "--all", what: "Keep non-technical roles too." },
        ],
        keywords: "company careers site workday baillie gifford employer own website",
      },
      {
        run: "npm run search:ats",
        what:
          "Read Scottish employers' own careers boards on Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Pinpoint and Recruitee - Sword Group, Abacus, FanDuel, Rockstar, xDesign, FreeAgent and more. Free, no key, full adverts.",
        when:
          "Every IT sweep, after Reed and Adzuna. It finds vacancies no job board has picked up. Keeps Scotland only unless you pass --uk.",
        flags: [
          { flag: "--company sword", what: "One employer (matches part of the name)." },
          { flag: "--uk", what: "Keep the rest of the UK too, not just Scotland." },
          { flag: "--all", what: "Keep senior and non-technical roles too." },
        ],
        keywords: "employer careers board greenhouse lever ashby workable smartrecruiters pinpoint sword abacus scotland waracle startup",
      },
      {
        run: "npm run search:getro",
        what:
          "Read the job boards of UK venture funds - Seedcamp, Kindred, firstminute, MMC and Accel - where every company is a funded startup. Keeps UK IT roles at companies under 200 staff, tags them small-company or startup, and reads each advert on the employer's own page. Free, no key.",
        when:
          "Whenever you want startups and small companies. The daily harvest runs it. The jobs it finds show up under the Small companies tile on the dashboard after a session imports them.",
        flags: [
          { flag: "--country Singapore", what: "Another country, by its English name." },
          { flag: "--network seedcamp", what: "One fund's board only." },
          { flag: "--all-sizes", what: "Keep companies of 200 staff and more too." },
          { flag: "--days 30", what: "A wider window than the default 14 days." },
          { flag: "--dry-run", what: "List what would be kept without opening any advert." },
        ],
        keywords: "startup small company venture fund portfolio seedcamp kindred firstminute mmc accel getro",
      },
      {
        run: "npm run search:wttj",
        what:
          "Read Welcome to the Jungle (the board that took over Otta), which states every company's headcount and founding year. Keeps UK IT adverts at companies under 250 staff and tags them small-company or startup. Free, no key.",
        when:
          "Now and then, not daily. The site blocks a fast reader, so this one reads a page every 8 seconds and stops at the first block - a run of 80 adverts takes about 11 minutes.",
        flags: [
          { flag: "--scotland", what: "Scottish cities only." },
          { flag: "--all-sizes", what: "Keep large employers too." },
          { flag: "--max-details 40", what: "Read fewer adverts (default 80)." },
          { flag: "--dry-run", what: "Show the shortlist from the sitemap without opening anything." },
        ],
        keywords: "welcome to the jungle otta startup small company headcount",
      },
      {
        run: 'npm run enrich -- --url "<link>"',
        what:
          "Read a job advert straight from its link: title, employer, salary, closing date and the full description.",
        when:
          "The first thing to try with any link you paste. Totaljobs, Reed's own pages and LinkedIn block it - those need the page saved as a PDF instead.",
        common: true,
        keywords: "fetch scrape read posting url paste link import single",
      },
      {
        run: "npm run alumni:find",
        what:
          "Find alumni of your own universities who work at the employers you want, so you can ask someone on the inside rather than applying cold. Your schools and target employers go in profile/alumni-search.json.",
        when:
          "An alumni referral gets a reply 40 to 55% of the time. A cold application gets one about 3% of the time. This is the highest-yield thing on the board.",
        common: true,
        flags: [
          { flag: "--dry-run", what: "Show the searches and spend nothing." },
          { flag: '--company "Acme Ltd"', what: "Just one employer. Repeatable." },
          { flag: "--school <key>", what: "One university only, by its key in alumni-search.json." },
        ],
        warning:
          "It never touches LinkedIn - it reads the public profile pages LinkedIn publishes to search engines. Connecting and messaging is always done by you, by hand. Automating that gets accounts permanently restricted.",
        keywords: "linkedin referral outreach network contacts university alumni people",
      },
      {
        run: "npm run search:reed -- --status",
        what: "How much of a source's free allowance is left. Works for reed, adzuna and brave.",
        keywords: "budget quota allowance remaining limit spend",
      },
      {
        run: "npm run apify:record -- --actor <name> --results <n> --cost <billed USD>",
        what: "Record what an Apify run actually cost, read from the billing page.",
        paid: true,
        warning:
          "Apify is the last resort and it spends real credit. Record every run from console.apify.com/billing rather than from arithmetic - estimating one got it wrong by more than double.",
        keywords: "linkedin glassdoor ledger",
      },
    ],
  },

  {
    id: "jobs",
    title: "Getting jobs onto the board",
    blurb: "Importing what a search found, and repairing jobs whose advert could not be read.",
    icon: "briefcase",
    commands: [
      {
        run: "npm run jobs:import -- ../data/inbox/x.json --dry-run",
        what: "Show what a batch of found jobs would add to the board, without adding it.",
        when: "Always before the real import.",
        common: true,
      },
      {
        run: "npm run jobs:import -- ../data/inbox/x.json",
        what: "Add a batch of found jobs to the board for real.",
      },
      {
        run: "npm run jobs:check-links",
        what:
          "List the job adverts that refuse to be read automatically - the ones showing an orange needs a PDF badge.",
        flags: [
          { flag: "--write", what: "Also fill in the blank fields from the pages that do open." },
          { flag: "--job <id>", what: "Just one job." },
          { flag: "--dry-run", what: "Look, change nothing." },
        ],
        keywords: "blocked broken dead gone description empty pdf badge",
      },
      {
        run: "npm run priority:set",
        what:
          "Show the Apply next list - the order Claude suggests applying in - checked against the board, so anything you have applied to or that has closed is marked.",
        when: "Claude rewrites it with --file after every search. You only need it to see the list in the terminal.",
        flags: [
          { flag: "--file <path>", what: "Replace the list for the side the file names (IT or Other) from a ranked file." },
          { flag: "--dry-run", what: "With --file: show the new list without writing it." },
        ],
        keywords: "priority apply next order first deadline closing rank",
      },
      {
        run: "npm run jobs:export",
        what: "Write the whole board out to data/board.md as one readable file.",
        when: "So Claude Code can read every job at once instead of querying the database job by job.",
        flags: [{ flag: "--status APPLIED", what: "Only the jobs at one status." }],
      },
    ],
  },

  {
    id: "documents",
    title: "CVs and cover letters",
    blurb:
      "The real deliverable is a Word file built from your own template, so the fonts, spacing, tab stops and footers survive untouched.",
    icon: "file-text",
    commands: [
      {
        run: "npm run cv:build -- --recipe ../applications/<slug>/cv-recipe.json --dry-run",
        what: "Show every edit a tailored CV would make to the template, and change nothing.",
        when:
          "Always first. A recipe that cannot find its anchor text fails loudly here, rather than quietly producing a CV that only looks tailored.",
        common: true,
      },
      {
        run: "npm run cv:build -- --recipe ../applications/<slug>/cv-recipe.json",
        what: "Build the tailored CV as a real .docx, attach it to the job, and score it against the advert.",
        warning:
          "Two pages maximum, measured by asking Word itself. Over-length means the file is deliberately not attached to the job at all.",
      },
      {
        run: "npm run cv:build -- --recipe ../profile/general-cv-recipe.json",
        what:
          "Rebuild the general CV - the untailored one, for approaching a manager directly, ApplyIQ and LinkedIn.",
        when:
          "Whenever master-cv.md gains something real. It carries no job id on purpose, so it never attaches itself to a job.",
        keywords: "everything untailored outreach applyiq linkedin general",
      },
      {
        run: "npm run cv:build -- --recipe ../profile/general-cyber-cv-recipe.json",
        what:
          "Rebuild the Cyber CV - the untailored one that leads with security operations, penetration testing and risk. It is the Cyber CV button in the dashboard header.",
        when:
          "For security analyst, SOC, penetration testing and information risk roles, and whenever master-cv.md gains security evidence or a certificate.",
        keywords: "cyber security general untailored soc analyst penetration risk",
      },
      {
        run: "npm run cv:build -- --recipe ../profile/general-balanced-cv-recipe.json",
        what:
          "Rebuild the Balanced CV - development and security in equal measure, with the data science side cut back. It is the Balanced CV button in the dashboard header.",
        when:
          "For a referral or a speculative approach where the role is not known, and whenever master-cv.md gains something real.",
        keywords: "balanced general untailored referral speculative development security",
      },
      {
        run: "npm run cv:build -- --recipe ../profile/general-other-cv-recipe.json",
        what:
          "Rebuild the Other CV - one page, for warehouse, production and workshop roles. It is the Other CV button on the Other jobs side of the dashboard.",
        when:
          "Whenever the work it leads with changes, a ticket is earned (forklift, first aid, CSCS), or hands-on experience grows.",
        keywords: "other backup warehouse production workshop one page untailored",
      },
      {
        run: "npm run letter:build -- --job <id>",
        what:
          "Turn a cover letter into a Word file styled from the same CV template, so the two match when they are sent together.",
        flags: [{ flag: "--file <letter.md>", what: "Build from a markdown file instead of from the app." }],
      },
      {
        run: "npm run ats:score -- --job <id>",
        what:
          "Score every CV held against a job the way the employer's screening software would, before a human ever sees it.",
        when:
          "Recruiters filter at 70 to 75. Treat 75 as the line, and below 65 do another tailoring pass. cv:build already runs this on every build.",
        common: true,
        flags: [
          { flag: "--verbose", what: "List exactly which terms matched and which are missing." },
          { flag: "--file <cv.docx>", what: "Score a file that is not attached to the job yet." },
          { flag: "--no-save", what: "Print the score and write nothing." },
        ],
        keywords: "keywords screening filter parse robot applicant tracking system",
      },
      {
        run: 'npm run cv:pages -- -Path "<file>" -Detail',
        what: "Ask Word for the real page count, and see what is spilling onto a third page.",
        keywords: "length overflow two pages measure fill",
      },
      {
        run: "npm run cv:build -- --inspect",
        what: "Print what is inside the CV template - every paragraph, so a recipe can target one.",
      },
      {
        run: "npm run style:check -- ../applications/<slug>/cover-letter.md",
        what:
          "Measure a cover letter against your own writing: sentence length, rhythm, and the habits an AI detector picks up on.",
        keywords: "voice tone ai detector sentence length corpus",
      },
    ],
  },

  {
    id: "app-content",
    title: "Putting work into the app",
    blurb:
      "Everything written for an application belongs in the app, not in a folder you have to go looking for. There are four destinations, and every piece of work is exactly one of them.",
    icon: "inbox",
    commands: [
      {
        run: "npm run doc:add -- --job <id> --kind cv --file ../applications/<slug>/cv.md",
        what: "Store a CV, or just its PROFILE paragraph, against a job.",
        flags: [{ flag: "--kind profile-paragraph", what: "The profile paragraph on its own." }],
      },
      {
        run: "npm run doc:add -- --job <id> --kind cover-letter --file ../applications/<slug>/cover-letter.md",
        what: "Store a cover letter against a job.",
      },
      {
        run: 'npm run note:add -- --job <id> --title "Application answer - <the question>" --file <path>',
        what:
          "Put anything that is not a CV or a letter into the job's notes: screening answers, why this company, a salary sentence, a follow-up email, a contact-form message.",
        when: "Every time. If you asked for it and it is not one of the two documents, it goes here.",
        common: true,
        flags: [
          { flag: '--text "..."', what: "Short answers, typed straight in." },
          { flag: "--match <name>", what: "Find the job by name instead of pasting an id." },
          { flag: "--dry-run", what: "See it before it is written." },
          { flag: "--replace --force", what: "Discard what is already there. It appends by default." },
          {
            flag: "<details><summary>Title</summary>",
            what:
              "Wrap a section of the markdown in <details> and it becomes a collapsible toggle in the note, closed until you open it. Add open to the tag to have it start expanded.",
          },
        ],
        keywords: "notes answer question screening competency why this company salary toggle collapse expand",
      },
      {
        run: 'npm run contact:add -- --name "<their name>" --company "<where>" --notes-file <path>',
        what:
          "Add somebody to the Network tab, with the research about them and their company in their notes.",
        when:
          "Anyone you are going to speak to yourself - an alumnus, a hiring manager, an agency consultant. Run it again on the same person and it updates them rather than adding a second card.",
        common: true,
        flags: [
          { flag: "--match <name>", what: "Update somebody who is already there." },
          { flag: "--stage MESSAGED", what: "Where the conversation has got to." },
          { flag: "--kind ALUMNI", what: "Which tier they are. Alumni replies at 40-55%." },
          { flag: "--kind COMPANY", what: "A company rather than a person - research it before anyone there is named. Its cards get their own section." },
          { flag: '--tags "priority-A,dundee"', what: "Company cards sort by the priority tag, then Dundee, Glasgow, Edinburgh." },
          { flag: '--profile-url "linkedin.com/in/…"', what: "Their profile, and --company-linkedin for the company page." },
          { flag: "--logged today", what: "Record that you spoke to them today." },
          { flag: "--follow-up 2026-09-19", what: "When to nudge. 4-7 days is the cadence that works." },
          { flag: "--job <id>", what: "Link the job that came out of the conversation." },
          { flag: "--list", what: "Everyone in the network, with their ids." },
          { flag: "--dry-run", what: "See it before it is written." },
        ],
        warning:
          "Nothing in this repo ever contacts anybody. Every request and every message is one you send yourself, from your own account - see docs/outreach-playbook.md.",
        keywords: "network contact people outreach alumni recruiter referral linkedin research",
      },
      {
        run: 'npm run research:add -- --title "<company>" --notes-file <path>',
        what:
          "Put a deep dive on a company, an event or an interview into the Research tab, linked to its jobs, people and certificates.",
        when:
          "Before an application to a company you really want, a careers fair, or an interview. Run it again on the same title and it updates the dossier rather than adding a second one.",
        common: true,
        flags: [
          { flag: "--match <title>", what: "Update a dossier that is already there." },
          { flag: "--kind COMPANY", what: "COMPANY, INTERVIEW, EVENT or TOPIC." },
          { flag: "--status READY", what: "TO_DO, RESEARCHING, READY or DONE." },
          { flag: "--ready-by 2026-10-10", what: "The interview, the fair, or the week roles open. Within 14 days it moves to the top." },
          { flag: "--website / --careers / --linkedin", what: "The three links shown on the dossier." },
          { flag: "--link-company", what: "Link every job and person on the board at the dossier's company." },
          { flag: "--job <id> / --contact <id> / --cert-match <name>", what: "Link one record. Each can be repeated." },
          { flag: '--heading "Interview prep"', what: "A heading above the appended notes." },
          { flag: "--list", what: "Every dossier, with its ids and link counts." },
          { flag: "--dry-run", what: "See it before it is written." },
        ],
        keywords: "research dossier company deep dive interview prep careers fair event",
      },
      {
        run: "npm run practice:add -- --job <id> --file <prep.json>",
        what: "The fourth destination: anything you have to say out loud for one employer.",
        when: "Interview questions for a named company. It drills in the Interviews tab and shows on the job page.",
        flags: [
          {
            flag: "--deck second-interview",
            what: "A separate deck for a later round, so a repeated first-round question does not overwrite the first-round card.",
          },
          { flag: "--dry-run", what: "See the cards before they are written." },
        ],
        keywords: "interview prep speaking spoken rehearse second round",
      },
      {
        run: "npm run note:sync -- --job <id> --dir <path to the clone> --watch",
        what:
          "During a timed technical test, push the plan and notes out of the assessment clone into the job's notes on every save.",
        when: "So nobody has to remember a command in the middle of a 90-minute test.",
        keywords: "assessment technical test timed live watch",
      },
    ],
  },

  {
    id: "backup",
    title: "Backups and the database",
    blurb:
      "Nothing runs on its own any more. The Back up DB button in the dashboard header is the whole mechanism, and it turns amber past 48 hours - that amber is the only reminder there is.",
    icon: "database",
    commands: [
      {
        run: "npm run db:backup",
        what: "Take a backup now. One dump is a complete restore, uploaded PDFs included.",
        when: "Before anything destructive, and whenever the dashboard button goes amber.",
        common: true,
        keywords: "dump save protect pg_dump export",
      },
      {
        run: "npm run db:backup -- --list",
        what: "What backups exist, and a warning if the newest one is over 48 hours old.",
      },
      {
        run: "npm run db:restore -- -Test",
        what:
          "Restore into a scratch database and verify it - every attachment, vault file and version re-hashed from the restored copy - leaving the live data completely untouched.",
        when: "The safe way to prove a backup actually works. Do this rather than trusting that it does.",
        flags: [
          {
            flag: "-Keep",
            what: "Leave the scratch copy in place so the app can be run against it. In Git Bash: DATABASE_URL=\"<your .env URL with /jobhunter_restore_test>\" npm run dev. Drop it afterwards.",
          },
        ],
      },
      {
        run: "npm run db:restore",
        what: "Restore the live database from a backup. It asks for confirmation first.",
        warning: "This replaces the live data. Take a fresh backup before running it.",
      },
      {
        run: "npm run files:sync",
        what: "Check that every uploaded PDF is in the database and not only sitting on the disk.",
        flags: [
          { flag: "--push", what: "Copy disk-only files into the database, so a backup captures them." },
          { flag: "--pull", what: "Write the files back out to disk after a restore." },
        ],
        warning:
          "A file reported as disk only is protected by no backup at all. Run --push before the next one.",
        keywords: "attachments pdf uploads missing",
      },
      {
        run: "npm run privacy:check",
        what:
          "Check that nothing personal is about to be published: your own terms from profile/private-terms.txt, plus email addresses, UK mobile numbers and LinkedIn profile links, in every file git would commit.",
        when: "Before every push to the app's repository - its history is public for good once the repository is.",
        flags: [{ flag: "--verbose", what: "Also list the personal terms it checked, and the author credit lines it allowed." }],
        warning:
          "It checks the code, not your data folder: your CVs and profile are never in git. Add any new name, employer or contact detail to profile/private-terms.txt. Your name as the app's author (desktop/package.json, a LICENSE copyright line) is allowed on purpose; an email or phone number there still fails.",
        keywords: "privacy personal data publish public repo secret name email phone check",
      },
      {
        run: "npm run vault -- status",
        what:
          "Compare your personal files on disk - CVs, letters, profile, research, CLAUDE.md - with the copies in the database.",
        when: "At the start of a session, and before you finish one.",
        common: true,
        keywords: "vault personal files cv letters profile sync disk database",
      },
      {
        run: "npm run vault -- push",
        what:
          "Save every new or changed personal file into the database as a new version. The Back up DB button does this for you first.",
        when: "After any CV, letter, recipe or research file is written.",
        flags: [
          { flag: "--dry-run", what: "List what would be saved, and save nothing." },
          { flag: "--force", what: "Keep the disk copy when the database changed too. The database copy stays as an older version." },
        ],
        warning: "These folders are not in git any more. A file that has never been pushed is in no backup at all.",
        keywords: "vault save store backup personal files",
      },
      {
        run: "npm run vault -- pull",
        what:
          "Write the personal files back out of the database onto the disk. It never overwrites a file you changed without --force.",
        when: "On a fresh copy of the repo, or after restoring a backup.",
        keywords: "vault restore download personal files",
      },
      {
        run: "npm run vault -- verify",
        what:
          "Prove every personal file on disk is in the database with exactly the same bytes, and re-hash the stored copies and attachments.",
        flags: [{ flag: "--deep", what: "Also re-hash every older version." }],
        keywords: "vault check integrity hash proof",
      },
      {
        run: "npm run vault -- log <path>",
        what: "Every saved version of one file. Get an old one back with: npm run vault -- get <path> --rev <n> --out <file>",
        keywords: "vault history revision version undo",
      },
      {
        run: "npm run vault -- search <text>",
        what: "Search the text of every personal file in the database.",
        keywords: "vault find grep search",
      },
      {
        run: "npm run harvest:archive",
        what:
          "Read every new harvest file into the archive in the database - one row per advert, however many searches found it - then back the archive up if it changed. Nothing is ever deleted.",
        when: "Rarely by hand. The daily harvest, the Collected adverts page and the Back up DB button all run it.",
        flags: [
          { flag: "--status", what: "How many adverts it holds, from which sources, and its last backup." },
          { flag: "--dry-run", what: "Show which files would be read, and write nothing." },
          { flag: "--restore", what: "Put the newest archive backup back. A real restore does this for you." },
        ],
        keywords: "harvest archive adverts research history sources keep",
      },
      {
        run: "npm run files:extract",
        what:
          "Re-read the text out of PDFs that are uploaded but have no text stored, which is what makes their jobs scoreable.",
        flags: [{ flag: "--all", what: "Redo every PDF, not only the empty ones." }],
      },
      {
        run: "npm run db:migrate -- --name <what-changed>",
        what:
          "Apply a change to the database schema, and save it as a migration in prisma/migrations so every other install - the desktop app included - gets the same change.",
        when: "After editing prisma/schema.prisma. Since 21 Nov 2026 this replaces db:push.",
        warning:
          "Take a backup first, then restart the dev server afterwards. The running server loaded the old database client when it started, and will show an error on every page until it is restarted. Do not use db:push any more - a change made that way is not recorded, and the next migration finds a database it does not recognise.",
        keywords: "schema prisma migrate generate push migration change",
      },
      {
        run: "npm run db:deploy",
        what: "Bring a database up to date with every saved migration, without asking anything.",
        when: "On a new computer or a fresh database, before the first start. The desktop app does this itself on every launch.",
        keywords: "prisma migrate deploy fresh install new database setup",
      },
      {
        run: "npm run db:generate",
        what: "Rebuild the code the app uses to talk to the database.",
        when:
          "If the site starts showing an Unknown argument error on every page after a schema change. Restart the dev server afterwards or it will keep using the old one.",
        warning:
          "On Windows this fails with an EPERM error while the dev server is running, because the server is holding the file open. Stop the server, run it, then start the server again.",
        keywords: "prisma client stale unknown argument eperm error 500",
      },
      {
        run: "npm run db:studio",
        what: "Open Prisma Studio and look through the raw database tables in a browser.",
      },
    ],
  },
];

/** Every command, flattened - for the search box and the counters. */
export const ALL_COMMANDS: { group: CommandGroup; command: Command }[] = COMMAND_GROUPS.flatMap(
  (group) => group.commands.map((command) => ({ group, command })),
);

/** The text a search query is matched against. */
export function haystack(group: CommandGroup, command: Command): string {
  return [
    command.run,
    command.what,
    command.when ?? "",
    command.keywords ?? "",
    group.title,
    ...(command.flags?.map((f) => `${f.flag} ${f.what}`) ?? []),
  ]
    .join(" ")
    .toLowerCase();
}
