import {
  Archive, BookOpen, KeyRound, Search, Link2, FileText, FolderTree, ShieldCheck, Server, Sunrise, Rocket, Plane, Sparkles, Mic, Compass, Bot,
} from "lucide-react";
import { Panel } from "@/components/ui";

export const metadata = { title: "Guide - Waypoint" };

/**
 * How the app and the Claude Code session work together - written for the user,
 * not for the session. CLAUDE.md is the session's rulebook and is four hundred
 * lines long; this is the part of it they need, in the order they meet it.
 *
 * Added 2026-10-08 with the Settings view. Keep it true: when a workflow changes
 * in CLAUDE.md, change the matching section here in the same commit.
 */

function Say({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-2xs text-fg-muted">
      {children}
    </code>
  );
}

function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-fg-muted">{children}</ol>;
}

function Points({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-fg-muted">{children}</ul>;
}

const ICON = { size: 13, "aria-hidden": true } as const;

const DESTINATIONS: [string, string][] = [
  ["A tailored CV or a cover letter", "The job page, in the Ready to send bar and under Files"],
  ["An answer to a form question, a salary sentence, a message", "The job's notes"],
  ["Something you have to say out loud for one job", "The Interview prep panel on the job page"],
  ["Anything about a person you are talking to", "Network"],
  ["A deep dive on a company, an event or an interview", "Research"],
  ["Study notes for a certificate", "Certs, on that certificate"],
  ["A reply in the AI chat you want to keep", "Save to notes or Save as cover letter, under the reply"],
];

export default function GuidePage() {
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <BookOpen size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Guide</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            The app is the front end; the Claude Code session in your terminal is the back end. You ask
            in the session, and the results appear here - press <strong className="font-medium text-fg-muted">Refresh</strong> in
            the header to see them.
          </p>
        </div>
      </header>

      <Panel title="Setting up" icon={<Compass {...ICON} />}>
        <Points>
          <li>
            <strong className="font-medium text-fg">Settings, Setup</strong> walks through everything the app needs to
            know about you, one step at a time: your name, where you search, your CV as a Word file (it becomes the template every
            tailored CV is edited in), your CV evidence bank, what you can apply for, your writing voice, an AI
            model and the backup folder. The dashboard points to it until it is done. A new install opens on a shorter
            version of it, the welcome screen, which asks only what the app cannot work without.
          </li>
          <li>
            <a href="/settings/search" className="text-accent-soft hover:underline">Settings &gt; Where you search</a> holds
            your country, your own area in it, your town, and the job titles to look for. The first tables on the
            dashboard are your area and the rest of your country, and the daily harvest searches for exactly what is
            there. Change the country or the area and the jobs you already have move to the right table; none are
            deleted.
          </li>
          <li>
            The text steps are the files in <Say>profile/</Say> - <Say>master-cv.md</Say>,{" "}
            <Say>candidate-profile.md</Say>, <Say>other-jobs-profile.md</Say> and <Say>writing-voice.md</Say> - so
            editing them there or in Setup is the same thing. Each starts from an example; lines in [square
            brackets] are the parts to replace. Other jobs is only for the Other side of the board - work outside
            your career that you would also take - and can be skipped.
          </li>
          <li>
            The evidence bank has <Say>Draft it with AI from my CV</Say>: your default AI model rewrites your CV
            into the bank&apos;s sections, keeping every job, number and date, and leaving a [square-bracket] prompt
            wherever your CV says nothing. It lands in the editor, not the file - read every line, add the detail
            your CV leaves out, and save.
          </li>
          <li>
            <strong className="font-medium text-fg">Settings, Profile</strong> also holds the jobs you cannot take - no
            security clearance, no driving licence, a minimum fit for remote jobs abroad. A job that breaks one is
            refused when a search is imported, whoever imports it, and the scoring rubric is told the same limits.
          </li>
          <li>
            The AI step says which features need no model, which work with a small model on this computer, and
            which need a capable hosted one with a large context window.
          </li>
          <li>
            Your CV needs a heading above its opening paragraph - <Say>Profile</Say>, <Say>Personal statement</Say>,{" "}
            <Say>Summary</Say>, <Say>About me</Say> or similar. That paragraph is the one a tailored CV rewrites; the
            upload step tells you if it cannot find one.
          </li>
        </Points>
      </Panel>

      <Panel title="Connecting your job sources" icon={<KeyRound {...ICON} />}>
        <Points>
          <li>
            Most sources need nothing. The ones that do are all on{" "}
            <a href="/settings/sources#keys" className="text-accent-soft hover:underline">Settings &gt; Sources</a>, with a link to
            get each key. Paste it, press <Say>Save and test</Say>, and the app says at once whether it works.
          </li>
          <li>
            Each source can hold up to ten keys. The first is the default, and if a source refuses it the next one takes
            over by itself. When a key shows <Say>Limit reached</Say>, the app stops and you decide whether to press{" "}
            <Say>Make default</Say> on another. Adzuna and Brave forbid using several accounts for that, so it is at your
            own risk.
          </li>
          <li>
            <strong className="font-medium text-fg">Adzuna</strong> and <strong className="font-medium text-fg">Reed</strong>:
            free, no card. The daily harvest uses them. Adzuna gives two values, an Application ID and a key, and needs both.
          </li>
          <li>
            <strong className="font-medium text-fg">Brave Search</strong>: web search for a connected agent, in any
            country. Brave asks for a card and gives $5 of free credit a month, about 1,000 searches. The app stops at 900
            a month and 100 a day.
          </li>
          <li>
            <strong className="font-medium text-fg">Indeed</strong>: no key. Add the Indeed connector to your Claude
            account, and Claude Code can search it.
          </li>
          <li>
            <strong className="font-medium text-fg">LinkedIn and Glassdoor</strong>: they block ordinary readers. Connect
            an Apify account to Claude Code (it can cost money), or save the job&apos;s page as a PDF and upload it to the job.
          </li>
          <li>
            The steps for Indeed and Apify are on the same page, under{" "}
            <a href="/settings/sources#agents" className="text-accent-soft hover:underline">through your agent</a>.
          </li>
        </Points>
      </Panel>

      <Panel title="Running a job search" icon={<Search {...ICON} />}>
        <Steps>
          <li>
            Say <Say>start job search</Say>. Claude asks one question first: IT, Other jobs, or both.
          </li>
          <li>
            Claude starts from what the daily harvest collected (below), then adds Indeed and Brave if you have
            connected them. Apify can cost real money, so have Claude tell you the price before each run.
          </li>
          <li>
            Every job is read in full and scored honestly before it is imported. New jobs land on the
            dashboard under <strong className="font-medium text-fg">New</strong>, and the tables are also
            shown in the chat.
          </li>
          <li>
            At the end, Claude re-ranks the <strong className="font-medium text-fg">Apply next</strong> tile on
            the dashboard: the order to apply in, with the reason on each row. A job closing on Friday goes
            above a higher score with no deadline. A job leaves the list as soon as you mark it applied or
            archived, or once its closing date passes. The switch above the list narrows it to your
            area, the rest of your country or international remote, with a count on each.
          </li>
          <li>
            Say <Say>search again</Say> if you want fresh results later the same day.
          </li>
        </Steps>
      </Panel>

      <Panel title="Jobs Abroad" icon={<Plane {...ICON} />}>
        <Steps>
          <li>
            The <strong className="font-medium text-fg">Abroad</strong> tab is the same board for jobs outside your home
            country that come with a work permit.
          </li>
          <li>
            <strong className="font-medium text-fg">Choose your countries</strong> in{" "}
            <a href="/settings/countries" className="text-accent-soft hover:underline">Settings &gt; Countries</a>:
            search the whole world list, add a country, put them in order, and tick{" "}
            <strong className="font-medium text-fg">IT</strong>, <strong className="font-medium text-fg">Other jobs</strong>{" "}
            or both for each. The tab then shows one table per country in that order, with a filter button for each
            country (and its count) above the tables, plus an <strong className="font-medium text-fg">IT / Other jobs</strong>{" "}
            filter once Other work is in play. A job in a country you have not listed still shows, marked as not on
            your list.
          </li>
          <li>
            Say <Say>run a Jobs Abroad search</Say> - it searches your countries, for the sides you ticked. On this tab
            on-site jobs are allowed, but every job must name the permit it would be done on, the employer must be able
            to sponsor, and the pay must reach that permit&apos;s floor. The permit shows under each job&apos;s title
            and in its country&apos;s heading.
          </li>
          <li>
            <strong className="font-medium text-fg">Other work abroad</strong> (warehouse, production, trades) is
            scored as Other work, with the permit and getting to the site as its biggest dimension. Many countries keep
            that work for their own citizens or fill it through government schemes, so expect few of these.
          </li>
          <li>
            Permit rules and salary floors change, so ask Claude to research a country before you rely on it, and keep
            what it finds in the Research tab.
          </li>
        </Steps>
      </Panel>

      <Panel title="Small companies and startups" icon={<Rocket {...ICON} />}>
        <Points>
          <li>
            Say <Say>search small companies</Say> (or ask for startups). Claude searches where small employers
            actually advertise: the job boards of venture funds, Welcome to the Jungle, and the hiring
            systems startups rent (Ashby, Workable, Recruitee and others).
          </li>
          <li>
            A job is tagged <strong className="font-medium text-fg">small company</strong> only when a board or
            the employer states it has fewer than 250 staff, and <strong className="font-medium text-fg">startup</strong>{" "}
            when it is also under ten years old or still raising early funding rounds. Size is never guessed.
          </li>
          <li>
            The <strong className="font-medium text-fg">Small companies</strong> tile on the dashboard opens
            them in two tables, startups first. They stay on the main board as well, and the Apply next list
            ranks them alongside everything else.
          </li>
        </Points>
      </Panel>

      <Panel title="The daily harvest" icon={<Sunrise {...ICON} />}>
        <Points>
          <li>
            Once a day it searches the free job boards that cover your country, for the job titles in{" "}
            <a href="/settings/search" className="text-accent-soft hover:underline">Where you search</a>. That page
            lists exactly what it runs. The UK has the most boards; 18 other countries have Adzuna; anywhere else it
            finds remote and startup jobs only.
          </li>
          <li>
            Adzuna and Reed each need a free key of your own - see <em>Connecting your job sources</em> above. A board
            with no key is skipped.
          </li>
          <li>
            Everything about it is in <strong className="font-medium text-fg">Settings - Sources</strong>, at the top:{" "}
            <Say>Run now</Say>, what the last run collected, and the schedule. <Say>In the app</Say> runs it at your
            time while the app is open (and when you next open it, if it was closed then) - in the desktop app and
            Docker too. <Say>Windows Task Scheduler</Say> (a copy from GitHub on Windows) also runs it while the app
            is closed. One schedule is enough; the page warns if both are on.
          </li>
          <li>
            Starting a search opens a window with every job board in it: which are done, how many adverts each gave, and
            why one did not work. Close it whenever you like - the search carries on, and <Say>View progress</Say> brings
            the window back. After a search, <Say>Details</Say> shows how it went.
          </li>
          <li>
            What it finds is listed under{" "}
            <a href="/adverts" className="text-accent-soft hover:underline">Collected adverts</a>, a button at the top of
            the dashboard. Press a title to read the advert, <Say>Add to board</Say> to make a job of it, or{" "}
            <Say>Hide</Say> to put it away - it stays hidden when the next search finds it again. The same opening on
            several job boards is one row, and jobs already on your board are left out.
          </li>
          <li>
            An advert you add arrives as New with its full text and no score. Score it from its page with{" "}
            <Say>Ask AI</Say>, or ask Claude or a connected agent to.
          </li>
          <li>
            Nothing reaches the board by itself, and it never spends money - the paid sources are never part of it.
          </li>
        </Points>
      </Panel>

      <Panel title="A job you found yourself" icon={<Link2 {...ICON} />}>
        <Steps>
          <li>Paste the link into the session. Claude reads the page, scores it and adds it to the board.</li>
          <li>
            Or add it yourself: <strong className="font-medium text-fg">Add job manually</strong> on the dashboard,
            paste the link and press <Say>Fill from the link</Say>. The app reads the posting - title, employer,
            location, salary, the closing date and the full description - into the empty fields; check them and
            save. Then score it from the job page with Ask AI.
          </li>
          <li>
            Some sites refuse to be read - LinkedIn, Glassdoor, CV-Library, Indeed alert links. Add the job
            here with just its title, save the advert as a PDF and upload it under{" "}
            <strong className="font-medium text-fg">Files</strong>. The orange{" "}
            <strong className="font-medium text-orange-300">needs a PDF</strong> badge clears by itself once
            the text is read. Sites change, so the banner on the job page also has{" "}
            <Say>Read the posting again</Say> - if the page opens now, the description and blank fields fill in.
          </li>
          <li>A job whose advert could not be read is left unscored rather than given a guessed score.</li>
        </Steps>
      </Panel>

      <Panel title="Changing many jobs at once" icon={<Archive {...ICON} />}>
        <Points>
          <li>
            Tick jobs on the dashboard and a bar appears: archive them, set their status, or press <Say>More</Say> to pin
            them, move them to the other side, copy their titles for a chat, or delete them. The box at the top of a table
            ticks that table, and holding Shift ticks everything between two boxes.
          </li>
          <li>
            <strong className="font-medium text-fg">Tidy up</strong>, at the top of the dashboard, finds the jobs for you:
            older than a month, a match below 6.0, a closing date that has passed, or any mix of those. It lists them first,
            so you can untick any you want to keep.
          </li>
          <li>
            It only touches jobs still marked New. Anything pinned, on your Apply next list, or with your notes, files or
            people is left alone, and a job with no score never counts as a low match.
          </li>
          <li>
            Archiving deletes nothing. Press <Say>Undo</Say> straight after, open Tidy up again to put the last lot back, or
            set the Status filter to Archived and tick the ones you want. Only Delete permanently cannot be undone.
          </li>
        </Points>
      </Panel>

      <Panel title="Getting an application written" icon={<FileText {...ICON} />}>
        <Steps>
          <li>
            Press the copy button on the job&apos;s row. It copies the title and the company, which is all the
            session needs - paste it and ask for a CV, a letter, or answers to the form&apos;s questions.
          </li>
          <li>
            If the posting asks for something only you know - a reference number, where you saw it, a
            salary figure - Claude asks before writing rather than inventing it.
          </li>
          <li>
            The finished Word files appear in the <strong className="font-medium text-fg">Ready to send</strong>{" "}
            bar on the job page, with the CV&apos;s ATS score next to it. Form answers go into the job&apos;s notes,
            with character counts.
          </li>
        </Steps>
      </Panel>

      <Panel title="Getting ready for an interview" icon={<Mic {...ICON} />}>
        <Steps>
          <li>
            Paste the invitation and ask for prep. Claude writes a research dossier (Research tab), a brief
            for the call in the job&apos;s notes, and a deck of cards for what that employer will ask. The deck
            shows in the job&apos;s <strong className="font-medium text-fg">Interview prep</strong> panel.
          </li>
          <li>
            <strong className="font-medium text-fg">Pin</strong> the deck for the interview coming up - the
            pin on its tile in the Interviews tab, or <Say>Pin to top</Say> on the deck&apos;s page. Pinned
            decks sit in their own <Say>Pinned</Say> group at the top of the tab. Unpin it after the call.
            Single cards keep their star, as before.
          </li>
          <li>
            <strong className="font-medium text-fg">Link</strong> a whole deck to a job with{" "}
            <Say>Link to a job</Say> on the deck&apos;s page, or <Say>Link a deck</Say> in the job&apos;s
            Interview prep panel. A standing deck such as <Say>Phone screens and video calls</Say> can sit on
            every job that will need it. <Say>Drill all</Say> on the job page runs every card in those decks
            in one session.
          </li>
        </Steps>
      </Panel>

      <Panel title="The AI chat - working without a Claude Code session" icon={<Sparkles {...ICON} />}>
        <Steps>
          <li>
            Connect a model under <strong className="font-medium text-fg">Settings - AI models</strong>: a cloud
            one with an API key (Claude, OpenAI, Gemini, OpenRouter, Groq, Mistral), or a free one running on this
            PC (Ollama or LM Studio). Press <strong className="font-medium text-fg">Test</strong> - it lists the
            models without spending anything - pick one, and save.
          </li>
          <li>
            The <strong className="font-medium text-fg">Chat</strong> tab is a conversation with that model.
            Your candidate profile and CV evidence go in as context, so the answers are about you. The switches
            above the message box turn each part on or off, with its size; on a small local model, keep only what
            the question needs. To talk about one job, press <Say>Job from the board</Say> there, search by title or
            company and pick it - the advert, its score and your notes go in, and the job buttons appear. The whole
            board is a switch of its own, off unless you want it.
          </li>
          <li>
            On a job page, press <strong className="font-medium text-fg">Ask AI</strong>. A chat opens down the
            right-hand side with the job already in it - the advert, its score and your notes - and the page
            narrows beside it, so nothing is hidden underneath. The buttons
            (<Say>Score this job</Say>, <Say>Build my CV</Say>, <Say>Draft a cover letter</Say>, interview questions
            and more) carry the same rules a Claude Code session follows. <Say>Score this job</Say> uses your own
            scoring rubric if you keep one, and otherwise the app&apos;s built-in one - the chip above the message box
            says <Say>built-in</Say> when it is. <Say>Build my CV</Say> writes only the profile paragraph; the app
            puts it into your own CV template and builds the Word file - its length checked, ATS-scored, and on the
            job as its CV - with every other line exactly as you wrote it. With no base recipe of your own, the CV
            may not run longer than your template.
          </li>
          <li>
            Under each reply: <strong className="font-medium text-fg">Save to notes</strong> appends it to the
            job&apos;s notes, <strong className="font-medium text-fg">Save as cover letter</strong> stores it under
            Application text, and a scoring reply offers <strong className="font-medium text-fg">Apply score to
            the job</strong>. The score kept is the lower of the model&apos;s own figure and what its six
            dimensions add up to.
          </li>
          <li>
            Claude Code is unchanged and still does searches, imports, the letter build and full CV tailoring
            (bullets and keyword lists, not just the profile). A cloud model is paid per token and gets the context with every
            message; a local one costs nothing and nothing leaves the PC.
          </li>
        </Steps>
      </Panel>

      <Panel title="Agents - Claude Code, Codex or Gemini CLI connected to the app" icon={<Bot {...ICON} />}>
        <Steps>
          <li>
            Open <strong className="font-medium text-fg">Settings - Agents</strong> and choose what an agent may do:{" "}
            <Say>Off</Say> (the default), <Say>Read only</Say> or <Say>Read and write</Say>.
          </li>
          <li>
            Copy the line for your agent from the same page and run it (Claude Code) or paste it into its settings
            file (Codex, Gemini CLI). The address is this app&apos;s own, so it only works while the app is open and
            only from this computer.
          </li>
          <li>
            Start the agent and ask in plain words: <Say>use waypoint to list my newest IT jobs</Say>,{" "}
            <Say>score the Acme job with the rubric</Say>, <Say>write a cover letter for it and save it</Say>. It
            works through the same checks as the app&apos;s buttons: an import is held to your rules, a score keeps
            the lower of the model&apos;s total and its weighted parts, notes are only ever added to, and nothing can
            be deleted. The page lists every tool.
          </li>
          <li>
            Or use Claude Code from the <strong className="font-medium text-fg">Chat</strong> tab: add{" "}
            <Say>Claude Code (installed on this PC)</Say> under Settings - AI models, press Test (it checks that it is
            installed and signed in), and pick it above the message box. Each message starts it in the background with
            no shell and no file access - only the tools above, as far as Settings - Agents allows - and each chat keeps
            its own session, so it remembers the conversation. Its tool calls fold away above each reply. It runs on
            Claude Code&apos;s own sign-in, however you set that up. If this computer has an ANTHROPIC_API_KEY and you want
            messages billed to it instead, tick that on the connection.
          </li>
          <li>
            Job adverts are written by strangers and can contain text aimed at an AI. The app tells every agent to
            treat them as data - but if you only want an agent to look, choose <Say>Read only</Say>.
          </li>
        </Steps>
      </Panel>

      <Panel title="Where everything Claude writes goes" icon={<FolderTree {...ICON} />} bodyClassName="p-0">
        <table className="w-full text-sm">
          <tbody>
            {DESTINATIONS.map(([what, where]) => (
              <tr key={what} className="border-b border-line last:border-0">
                <td className="px-4 py-2 text-fg-muted">{what}</td>
                <td className="px-4 py-2 text-fg">{where}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <Panel title="Keeping your data safe" icon={<ShieldCheck {...ICON} />}>
        <Points>
          <li>
            Backups are manual. Press <strong className="font-medium text-fg">Back up DB</strong> on the
            dashboard; it turns amber when the newest backup is more than 48 hours old.
          </li>
          <li>
            Backups go to the folder chosen under <strong className="font-medium text-fg">Settings, Storage &amp; folders</strong>. Pick one that
            Google Drive, OneDrive or Dropbox syncs, so a copy leaves this computer. To change it, press <strong className="font-medium text-fg">Browse...</strong> and pick a folder, or paste a path;
            the CV template is chosen the same way. Uploaded PDFs are inside the database, so one backup
            restores everything.
          </li>
          <li>
            Your CVs, letters, profile and research live in the database too, in the vault, with every
            version kept. The button saves any changed file there before it takes the backup, and puts a
            plain zip of them next to it that opens without the database. The backup is the only copy that
            leaves this computer - press the button after a day of applications.
          </li>
          <li>
            Every advert any search has ever found is kept for research, in the harvest archive - over 33,000
            of them. It is backed up in its own file, so your daily backups stay small.
          </li>
          <li>
            To prove a backup works, run <Say>npm run db:restore -- -Test</Say>. It restores into a
            scratch copy and checks every file, byte for byte, without touching your data.
          </li>
          <li>
            To move to another computer or a newer version of the app, use{" "}
            <strong className="font-medium text-fg">Settings, Backup &amp; restore</strong>. It downloads
            everything as one <Say>.jhbackup</Say> file and imports one, checking the whole file first and
            saving a safety copy of your current data before it replaces anything.
          </li>
          <li>Claude takes a backup itself before anything destructive, such as a database change.</li>
        </Points>
      </Panel>

      <Panel title="The app itself" icon={<Server {...ICON} />}>
        <Points>
          <li>
            You run the app in your own terminal with <Say>cd web &amp;&amp; npm run dev</Say>, on port 37370.
            Claude never starts or stops it - if it needs the port, it asks you first.
          </li>
          <li>
            After a change to the database structure, the app needs a restart. Claude says so when it
            happens; until then a page may show an error that is not a real fault.
          </li>
          <li>If the app ever loses its styling, stop it, delete <Say>web/.next</Say>, and start it again.</li>
          <li>
            There is also a <strong className="font-medium text-fg">desktop version</strong> (in{" "}
            <Say>desktop/</Say>) with its own database built in - no Docker, no terminal. It keeps its data in
            its own folder (<Say>%APPDATA%\Waypoint - Job Hunter</Say> on Windows, or{" "}
            <Say>%APPDATA%\Job Hunter</Say> for an install from before the rename), separate from this one, and never uses
            port 37370. To move your data into it, download a backup under Settings, Backup &amp; restore,
            and import it there; your files are written back to its data folder automatically.
          </li>
          <li>
            Its installers are built on GitHub: Actions, <Say>Desktop builds</Say>, Run workflow - or push a
            version tag such as <Say>v1.0.0</Say> to get a draft release. Windows has an installer and a
            portable zip (unzip and run; its data stays in the <Say>Waypoint Data</Say> folder beside it),
            macOS a .dmg for Apple Silicon and Intel, Linux an AppImage and a .deb. They are not signed yet,
            so Windows shows <em>Windows protected your PC</em> (More info, Run anyway), and macOS refuses
            the first launch until you press Open Anyway under System Settings, Privacy &amp; Security.
          </li>
          <li>
            And a <strong className="font-medium text-fg">web version in Docker</strong>:{" "}
            <Say>docker compose up -d</Say> in the repo starts the app and its own database, at{" "}
            <Say>http://localhost:37372</Say>. It has no login, so it is reachable from this computer only.{" "}
            <Say>INSTALL.md</Say> has every way to install, for anyone you share the app with.
          </li>
          <li>
            Your name lives in <strong className="font-medium text-fg">Settings, Profile</strong>, not in the
            code: the header shows it and every CV and letter is saved under it. Before pushing the code
            anywhere, ask for <Say>npm run privacy:check</Say> - it fails if a name, contact or employer of
            yours has slipped into a tracked file.
          </li>
        </Points>
      </Panel>
    </div>
  );
}
