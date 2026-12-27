import { serverZone } from "@/lib/dates";
import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { Nav } from "@/components/nav";
import { HideOnWelcome } from "@/components/welcome/hide-on-welcome";
import { ProfileIdentity } from "@/components/profile-identity";
import { NavigationProvider } from "@/components/navigation-progress";
import { RefreshButton } from "@/components/refresh-button";
import { SettingsButton } from "@/components/settings-nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Waypoint - Job Hunter",
  description: "A job-search command centre: every job, application and document in one place",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    /*
      Extensions inject attributes before React hydrates, and they do it on BOTH
      elements: password managers and Grammarly touch <body>, while Dark Reader
      stamps data-darkreader-proxy-injected on <html>. Only <body> was suppressed,
      so a refresh with Dark Reader on threw a hydration mismatch that pointed at
      this file as though the app were at fault. Neither is a real mismatch and
      neither is under our control, so both are suppressed - and nothing else is.
    */
    <html lang="en-GB" data-tz={serverZone()} suppressHydrationWarning>
      <body suppressHydrationWarning className="min-h-screen bg-canvas text-base text-fg">
        {/* Draws the progress bar across the top, and lets anything below start
            a navigation that the bar knows about. */}
        <NavigationProvider>
          {/* Straight past the header to the content, for anyone driving by keyboard. */}
          <a
            href="#main"
            className="skip-link rounded-control bg-accent px-3 py-2 text-sm font-semibold text-[#06121f]"
          >
            Skip to content
          </a>

          <HideOnWelcome>
          <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur">
            <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-5 xl:gap-5">
              <Link
                href="/"
                aria-label="Waypoint - dashboard"
                className="flex shrink-0 items-center gap-2.5 font-semibold tracking-tight text-fg"
              >
                <Logo size={40} />
                <span className="hidden text-[15px] md:inline">Waypoint</span>
              </Link>

              <Nav />

              <div className="ml-auto flex shrink-0 items-center gap-3">
                {/* Identity from Settings > Profile, and the first thing to go
                    when the window is narrow. 2xl, not xl: with the tab labels
                    it needs ~1500px. */}
                <ProfileIdentity />
                {/* On every page, in the same place. Everything these three
                    pages show is written by a Claude Code session in another
                    window, and none of it reaches the browser on its own. */}
                <RefreshButton />
                {/* Sources, Commands and the Guide live behind this. */}
                <SettingsButton />
              </div>
            </div>
          </header>
          </HideOnWelcome>

          <main id="main" tabIndex={-1} className="mx-auto max-w-[1600px] px-5 py-6">
            {children}
          </main>
        </NavigationProvider>
      </body>
    </html>
  );
}
