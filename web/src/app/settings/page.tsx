import { ChevronRight, Settings } from "lucide-react";
import { ProgressLink } from "@/components/navigation-progress";
import { ALL_COMMANDS } from "@/lib/commands";
import { SETTINGS_PAGES } from "@/lib/settings";
import { readHarvest } from "@/lib/sources";
import { formatDateTime } from "@/lib/utils";
import { listProviders } from "@/lib/llm/providers";
import { backupDir } from "@/lib/paths";
import { setupStatus } from "@/lib/setup";
import { prisma } from "@/lib/db";
import { countryName } from "@/lib/countries";
import { getHome } from "@/lib/home";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings - Waypoint" };

/**
 * Settings - the reference pages, one click behind the gear in the header.
 *
 * Their words, 2026-10-08: "I need a Settings view for the website use a setting
 * icon to load also with back buttons and other stuff, you can pass the sources
 * page into that, also need app command and guidance page in the settings.
 * settings will have more options later these are for just now."
 *
 * The cards come from SETTINGS_PAGES, the same list the back bar reads, so a new
 * settings page is a folder plus one entry in lib/settings.ts.
 */
export default async function SettingsPage() {
  const [harvest, providers, setup, home] = await Promise.all([
    readHarvest(),
    listProviders().catch(() => []),
    setupStatus(),
    getHome(prisma),
  ]);
  const defaultAi = providers.find((p) => p.isDefault) ?? providers[0];
  const failed = harvest?.results.filter((r) => !r.ok).length ?? 0;

  // One live fact per card, so the page is worth opening and not just a menu.
  const hints: Record<string, string> = {
    "/settings/setup": setup.complete ? "All steps done" : `${setup.count} of ${setup.total} steps done`,
    "/settings/search": `${countryName(home.country)}${home.area ? `, ${home.area} first` : ""}${home.saved ? "" : " · not saved yet"}`,
    "/settings/sources": harvest
      ? `Last daily harvest ${formatDateTime(harvest.finishedAt)}` +
        (failed ? ` · ${failed} step${failed === 1 ? "" : "s"} failed` : "")
      : "The daily harvest has not run yet",
    "/settings/ai": defaultAi
      ? `${providers.length} connection${providers.length === 1 ? "" : "s"} · default ${defaultAi.name}${defaultAi.model ? ` / ${defaultAi.model}` : ""}`
      : "Nothing connected yet",
    "/settings/storage": `Backups go to ${backupDir()}`,
    "/settings/backup": "One file with everything, for a new install or a newer version",
    "/settings/commands": `${ALL_COMMANDS.length} commands`,
    "/settings/guide": "Start here if something in the app is unclear",
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <Settings size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Settings</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            The reference pages behind the board: where jobs come from, the AI models the app can
            talk to, every command, and how the app works with the Claude Code session.
          </p>
        </div>
      </header>

      <ul className="grid gap-3 sm:grid-cols-2">
        {SETTINGS_PAGES.map(({ href, title, blurb, icon: Icon }) => (
          <li key={href}>
            <ProgressLink
              href={href}
              className="group flex h-full items-start gap-3 rounded-panel border border-line bg-surface p-4 transition hover:border-line-2 hover:bg-surface-2"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
                <Icon size={16} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-[15px] font-semibold tracking-tight text-fg">
                  {title}
                  <ChevronRight
                    size={14}
                    aria-hidden
                    className="text-fg-faint transition group-hover:translate-x-0.5 group-hover:text-fg-muted"
                  />
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-fg-subtle">{blurb}</span>
                <span className="mt-2 block text-2xs text-fg-faint [overflow-wrap:anywhere]">{hints[href]}</span>
              </span>
            </ProgressLink>
          </li>
        ))}
        <li className="flex items-center justify-center rounded-panel border border-dashed border-line p-4 text-xs text-fg-faint">
          More settings will be added here.
        </li>
      </ul>
    </div>
  );
}
