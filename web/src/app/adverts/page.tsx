import { Suspense } from "react";
import { Inbox } from "lucide-react";
import { AdvertFilters } from "@/components/adverts/advert-filters";
import { AdvertList } from "@/components/adverts/advert-list";
import { AdvertSearch } from "@/components/adverts/advert-search";
import { ChipNav } from "@/components/chip-nav";
import { ProgressLink } from "@/components/navigation-progress";
import { StaleWhileLoading } from "@/components/stale-while-loading";
import { TrackSwitch } from "@/components/track-switch";
import { EmptyState, FilterBarSkeleton, buttonClass } from "@/components/ui";
import { unreadFiles } from "@/lib/advert-sync";
import { ADVERT_DAYS, PLACES, listAdverts, type Place } from "@/lib/adverts";
import { prisma } from "@/lib/db";
import { planHarvest } from "@/lib/harvest-plan";
import { harvestRunning } from "@/lib/harvest-schedule";
import { countryText, getHome, homeBucketMeta } from "@/lib/home";
import { readHarvest } from "@/lib/sources";
import { getCountrySettings } from "@/lib/target-countries";
import { currentTrack } from "@/lib/track-server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Collected adverts - Waypoint" };

type SP = Record<string, string | string[] | undefined>;
const PAGE = 50;

/**
 * What the daily search found, for the user to pick from - 2026-12-26. Add to board
 * makes a job of an advert, Hide puts it away (lib/adverts.ts). It follows the
 * IT / Other switch like the dashboard, whose header links here.
 */
export default async function AdvertsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k])?.trim() || undefined;
  const asked = Number(one("days"));
  const days = ADVERT_DAYS.find((d) => d === asked) ?? 14;
  const place = PLACES.find((p) => p === one("place")) ?? null;
  const hidden = one("hidden") === "1";
  const show = Math.min(1000, Math.max(PAGE, Number(one("show")) || PAGE));

  const track = (await currentTrack()) === "OTHER" ? "OTHER" : "IT";
  const [list, home, countries, last, unread] = await Promise.all([
    listAdverts(prisma, { side: track, days, q: one("q"), place, source: one("source"), hidden, show }),
    getHome(prisma),
    getCountrySettings(prisma),
    readHarvest(),
    unreadFiles(prisma),
  ]);

  const link = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams();
    for (const k of ["q", "days", "place", "source", "hidden", "show"]) {
      const v = k in patch ? patch[k] : one(k);
      if (v) next.set(k, v);
    }
    const qs = next.toString();
    return qs ? `/adverts?${qs}` : "/adverts";
  };
  const names = homeBucketMeta(home);
  const placeName: Record<Place, string> = {
    area: names.SCOTLAND.short,
    country: names.UK.short,
    outside: `Outside ${countryText(home.country)}`,
  };
  const shownPlaces = PLACES.filter((p) => p !== "area" || home.area);
  const everywhere = list.places.area + list.places.country + list.places.outside;
  const filtered = Boolean(one("q") || one("source") || place);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-end gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-fg">Collected adverts</h1>
            <p className="mt-0.5 text-xs text-fg-faint">
              What the daily search found. Add the ones you like to your board, and hide the rest.
            </p>
          </div>
          <TrackSwitch track={track} />
        </div>
        <AdvertSearch
          running={harvestRunning()}
          unread={unread}
          last={last?.finishedAt ?? null}
          failed={last?.results.filter((r) => !r.ok).length ?? 0}
          ready={planHarvest(home, countries.targets).length > 0}
        />
      </header>

      <Suspense fallback={<FilterBarSkeleton />}>
        <AdvertFilters sources={list.sources} hiddenCount={hidden ? null : list.hidden} />
      </Suspense>

      <StaleWhileLoading className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          {shownPlaces.length > 1 && (
            <ChipNav
              label="Adverts by place"
              items={[null, ...shownPlaces].map((p) => ({
                key: p ?? "all",
                text: p ? placeName[p] : "Everywhere",
                count: p ? list.places[p] : everywhere,
                href: link({ place: p, show: null }),
                on: p === place,
              }))}
            />
          )}
          {list.onBoard > 0 && !hidden && (
            <p className="text-xs text-fg-faint">
              {list.onBoard} more {list.onBoard === 1 ? "is" : "are"} already on your board.
            </p>
          )}
        </div>

        {list.items.length === 0 ? (
          <EmptyState
            icon={<Inbox size={22} />}
            message={hidden ? "Nothing hidden here." : filtered ? "No adverts match these filters." : "No adverts here yet."}
            hint={
              filtered
                ? "Try fewer words, another place, or a longer time."
                : hidden
                  ? "An advert you hide is kept here, so you can bring it back."
                  : track === "OTHER" && home.saved && !home.otherTitles.length
                    ? "Your search has no job titles for Other jobs. Add some under Settings, Where you search."
                    : "Press Search now, or set a time for the daily search under Settings, Sources."
            }
          />
        ) : (
          <>
            <AdvertList
              /* A different list starts with nothing open and nothing marked added. */
              key={`${track}-${hidden}`}
              items={list.items}
              side={track}
              hidden={hidden}
            />
            {list.total > list.items.length && (
              <div className="flex items-center justify-center gap-3 text-xs text-fg-faint">
                {list.items.length} of {list.total}
                <ProgressLink href={link({ show: String(show + PAGE) })} scroll={false} className={buttonClass()}>
                  Show {Math.min(PAGE, list.total - list.items.length)} more
                </ProgressLink>
              </div>
            )}
          </>
        )}
      </StaleWhileLoading>
    </div>
  );
}
