import { ListChecks, MapPin } from "lucide-react";
import { prisma } from "@/lib/db";
import { getHome, usesBuiltInPlan } from "@/lib/home";
import { getCountrySettings } from "@/lib/target-countries";
import { describePlan, planHarvest } from "@/lib/harvest-plan";
import { hasKey } from "@/lib/source-key-info";
import { sourceKeyStatus } from "@/lib/source-keys";
import { Panel } from "@/components/ui";
import { SearchSettingsForm } from "@/components/settings/search-settings-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Where you search - Settings - Waypoint" };

/**
 * Settings > Where you search - 2026-12-25. The home country, the user's own area, and
 * the job titles - until then the UK, Scotland and one person's titles were in the
 * code. See lib/home.ts; the daily search it leads to is lib/harvest-plan.ts.
 */
export default async function SearchSettingsPage() {
  const [home, countries, keys] = await Promise.all([getHome(prisma), getCountrySettings(prisma), sourceKeyStatus(prisma)]);
  const plan = describePlan(planHarvest(home, countries.targets));
  const missing = [
    plan.some((p) => p.source === "Adzuna") && !hasKey(keys, "adzuna") && "Adzuna",
    plan.some((p) => p.source === "Reed") && !hasKey(keys, "reed") && "Reed",
  ].filter(Boolean);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <MapPin size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Where you search</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            Your country, your part of it, and the job titles to look for. It decides the tables on your board and what
            the daily search collects. Countries you would move to are separate, under{" "}
            <a href="/settings/countries" className="text-accent-soft hover:underline">Countries</a>.
          </p>
        </div>
      </header>

      {usesBuiltInPlan(home) && (
        <p className="rounded-control bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-200 ring-1 ring-inset ring-amber-400/30">
          Not saved yet. Your daily search still runs the original list of searches, which is longer than the one these
          settings would build. Saving replaces it with a search made from this page.
        </p>
      )}

      <SearchSettingsForm initial={home} />

      <Panel title="What the daily search runs" icon={<ListChecks size={13} className="text-accent" aria-hidden />}>
        {plan.length === 0 ? (
          <p className="text-sm text-fg-muted">
            Nothing yet. Add at least one job title above and save.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {plan.map((p) => (
              <li key={p.source} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 text-sm">
                <span className="w-44 shrink-0 text-fg">{p.source}</span>
                <span className="min-w-0 flex-1 text-xs text-fg-subtle">{p.passes.join(", ")}</span>
              </li>
            ))}
          </ul>
        )}
        {missing.length > 0 && (
          <p className="mt-3 text-xs text-amber-300">
            {missing.join(" and ")} {missing.length === 1 ? "needs" : "need"} a free key first - add it under{" "}
            <a href="/settings/sources#keys" className="underline">Sources</a>.
          </p>
        )}
        <p className="mt-3 text-2xs leading-relaxed text-fg-faint">
          Run it, or set the time it runs each day, under{" "}
          <a href="/settings/sources" className="text-accent-soft hover:underline">Sources</a>. What it finds is
          listed under <a href="/adverts" className="text-accent-soft hover:underline">Collected adverts</a>, where you
          choose what goes on your board. A connected agent (Settings, Agents) can also do that for you.
        </p>
      </Panel>
    </div>
  );
}
