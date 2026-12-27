import { ArchiveRestore, BookOpen, Bot, Compass, Earth, HardDrive, MapPin, Radio, Sparkles, Terminal, UserRound, type LucideIcon } from "lucide-react";

/**
 * The pages under Settings - one list, read by the Settings page's cards and by
 * the back-and-breadcrumb bar on every page inside it, so the two cannot drift.
 *
 * Added 2026-10-08. A new settings page is a folder under app/settings plus one
 * entry here.
 */
export type SettingsPage = {
  href: string;
  title: string;
  /** One line on the Settings page card. */
  blurb: string;
  icon: LucideIcon;
};

export const SETTINGS_PAGES: SettingsPage[] = [
  {
    /* 2026-11-22: the first run, step by step - the name, the CV, the three
       profile files, an AI model and the backup folder (lib/setup.ts). */
    href: "/settings/setup",
    title: "Setup",
    blurb: "Step by step: where you search, your CV, what you can apply for, how you write, an AI model and where backups go.",
    icon: Compass,
  },
  {
    /* 2026-11-21: the name and headline, so no one's name is in the code. */
    href: "/settings/profile",
    title: "Profile",
    blurb: "Your name and headline, and the jobs you cannot take - refused at import so they never reach your board.",
    icon: UserRound,
  },
  {
    /* 2026-12-25: the home country, area and job titles, so the app works for a
       job search anywhere and not only the owner's (lib/home.ts). */
    href: "/settings/search",
    title: "Where you search",
    blurb: "Your country, your area and the job titles to look for - they decide your board's tables and the daily search.",
    icon: MapPin,
  },
  {
    /* 2026-11-29: "through the setting we should be able to search add the
       countries" - the countries searched outside the home country, each with
       its own table and filter on Jobs Abroad (lib/target-countries.ts). */
    href: "/settings/countries",
    title: "Countries",
    blurb: "The countries you would move to for work - IT, Other or both in each. Each gets its own table and filter on Jobs Abroad.",
    icon: Earth,
  },
  {
    href: "/settings/sources",
    title: "Sources",
    blurb: "The daily search, the keys for Adzuna, Reed and Brave, how to connect Indeed and LinkedIn, and what each costs.",
    icon: Radio,
  },
  {
    /* 2026-11-08: any LLM, by API key or on this PC, for the Chat tab and the
       Ask AI panel on a job - the app working without a Claude Code session. */
    href: "/settings/ai",
    title: "AI models",
    blurb: "Connect Claude, OpenAI, Gemini or a local model (Ollama, LM Studio) for the Chat tab and Ask AI.",
    icon: Sparkles,
  },
  {
    /* 2026-11-22: "connect, claude code, codex, or gemini into the app" - the
       MCP server (lib/mcp), off until switched on here. */
    href: "/settings/agents",
    title: "Agents",
    blurb: "Connect Claude Code, Codex or Gemini CLI to the app over MCP, and choose what they may read and change.",
    icon: Bot,
  },
  {
    /* 2026-11-21: "give users choice to give there paths for like DB backup" -
       the backup folder and the Word template, per computer. */
    href: "/settings/storage",
    title: "Storage & folders",
    blurb: "Choose where backups go and which Word file your CVs are built from; see every folder the app uses.",
    icon: HardDrive,
  },
  {
    /* 2026-11-21: the whole database as one portable file, and importing one -
       how data moves into the desktop app and between versions. */
    href: "/settings/backup",
    title: "Backup & restore",
    blurb: "Download all of your data as one file, or import one into this install or a newer version.",
    icon: ArchiveRestore,
  },
  {
    href: "/settings/commands",
    title: "Commands",
    blurb: "Every command in the project, with what it does, when to use it and its warnings.",
    icon: Terminal,
  },
  {
    href: "/settings/guide",
    title: "Guide",
    blurb: "How the app and the Claude Code session work together, and what to ask for.",
    icon: BookOpen,
  },
];
