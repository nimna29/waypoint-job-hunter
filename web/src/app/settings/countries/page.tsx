import { Earth } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCountrySettings } from "@/lib/target-countries";
import { CountrySettingsForm } from "@/components/settings/country-settings";
import { countryName } from "@/lib/countries";
import { getHome } from "@/lib/home";

export const dynamic = "force-dynamic";
export const metadata = { title: "Countries - Settings - Waypoint" };

/**
 * Settings > Countries - 2026-11-29. The countries searched outside the home
 * country, with IT, Other or both for each. See lib/target-countries.ts.
 */
export default async function CountriesSettingsPage() {
  const [settings, groups, home] = await Promise.all([
    getCountrySettings(prisma),
    prisma.job.groupBy({
      by: ["countryCode"],
      where: { track: "ABROAD", status: { not: "ARCHIVED" } },
      _count: { _all: true },
    }),
    getHome(prisma),
  ]);
  const jobCounts = Object.fromEntries(groups.map((g) => [g.countryCode.toUpperCase(), g._count._all]));

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <Earth size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Countries</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            The countries you would move to for work, and whether to look for IT work, Other work or both in each.
            Every country gets its own table and filter on <a href="/abroad" className="text-accent-soft hover:underline">Jobs Abroad</a>,
            in the order you set here, and a search - the daily one where a free job board covers the country, or one by Claude Code or a connected
            agent - looks in these countries.
          </p>
        </div>
      </header>

      <CountrySettingsForm initial={settings} jobCounts={jobCounts} home={home.country} />

      <div className="space-y-1.5 rounded-panel border border-line px-4 py-3 text-xs leading-relaxed text-fg-subtle">
        <p>
          <span className="font-medium text-fg-muted">Every job abroad needs a work permit.</span> A job only goes on
          Jobs Abroad when it names the permit it would be done on, and the scoring checks it first. Many countries
          keep manual and low-paid work for their own citizens, or fill it only through government schemes and
          agencies, so expect far fewer Other jobs than IT ones.
        </p>
        <p>
          <span className="font-medium text-fg-muted">Your home country is {countryName(home.country)}.</span> Its jobs are on the
          main board, in their own tables - change it under{" "}
          <a href="/settings/search" className="text-accent-soft hover:underline">Where you search</a>. Removing a country here never deletes its jobs - they stay on Jobs Abroad
          under &quot;Not on your country list&quot;.
        </p>
      </div>
    </div>
  );
}
