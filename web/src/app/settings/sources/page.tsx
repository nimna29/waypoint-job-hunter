import { prisma } from "@/lib/db";
import { harvestStatus } from "@/lib/harvest-schedule";
import { HarvestPanel } from "@/components/settings/harvest-panel";
import { KeyRound, Plug } from "lucide-react";
import { AgentSources } from "@/components/settings/agent-sources";
import { SourceKeysForm } from "@/components/settings/source-keys-form";
import { Card, EmptyState, Panel, Stat } from "@/components/ui";
import { countryText, getHome, isScotland } from "@/lib/home";
import { getMcpMode } from "@/lib/mcp/settings";
import { planHarvest } from "@/lib/harvest-plan";
import { hasKey, keyInUse, type KeySource } from "@/lib/source-key-info";
import { sourceKeyStatus } from "@/lib/source-keys";
import { getCountrySettings } from "@/lib/target-countries";
import { cn, formatDateTime, relativeDays } from "@/lib/utils";
import {
  DEAD_ENDS,
  SOURCES,
  lastRun,
  readApifyLedger,
  readUsage,
  type SourceSpec,
} from "@/lib/sources";

export const dynamic = "force-dynamic";

const TONE = {
  good: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/20",
  todo: "bg-amber-500/10 text-amber-300 ring-amber-500/20",
  agent: "bg-sky-500/10 text-sky-300 ring-sky-500/20",
} as const;

function Pill({ tone, href, children }: { tone: keyof typeof TONE; href?: string; children: React.ReactNode }) {
  const look = cn("shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-medium ring-1 ring-inset", TONE[tone]);
  return href ? (
    <a href={href} className={cn(look, "hover:brightness-125")}>
      {children}
    </a>
  ) : (
    <span className={look}>{children}</span>
  );
}

/** What this source needs before it can be used here, or that it is ready. */
function State({ s, connected, refused, limited, agents }: { s: SourceSpec; connected: boolean; refused: boolean; limited: boolean; agents: boolean }) {
  if (limited) return <Pill tone="todo" href="#keys">Limit reached</Pill>;
  if (refused) return <Pill tone="todo" href="#keys">Key refused</Pill>;
  if (s.access === "key") return connected ? <Pill tone="good">Key saved</Pill> : <Pill tone="todo" href="#keys">Add a key</Pill>;
  if (s.access === "agent") return <Pill tone="agent" href={agents ? "#agents" : "/settings/agents"}>Through your agent</Pill>;
  return <Pill tone="good">Ready</Pill>;
}

/** A used/allowance bar. Turns amber then red as an allowance runs down. */
function Budget({ label, used, cap }: { label: string; used: number; cap: number }) {
  const pct = Math.min(100, (used / cap) * 100);
  const tone = pct >= 90 ? "bg-rose-500" : pct >= 70 ? "bg-amber-500" : "bg-sky-500";
  return (
    <div>
      <div className="flex items-baseline justify-between text-2xs">
        <span className="text-fg-subtle">{label}</span>
        <span className="tabular-nums text-fg-subtle">
          {used} / {cap}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/5">
        <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

type Row = SourceSpec & {
  jobsOnBoard: number;
  usage: Awaited<ReturnType<typeof readUsage>>;
  run: Awaited<ReturnType<typeof lastRun>>;
};

/** The desktop app and Docker carry no commands to run. */
const HAS_COMMANDS = !process.env.JOBHUNTER_SCRIPTS_DIR;

export default async function SourcesPage() {
  // Where the jobs actually on the board came from. This is the number that
  // matters: an allowance spent on a source that never produced a job is waste.
  const bySource = await prisma.job.groupBy({
    by: ["source"],
    _count: { _all: true },
  });
  // "ats:workable", "apify:linkedin" and "brave:linkedin" belong to the source
  // before the colon, so they count on that source's card.
  const sourceKey = (source: string) => source.toLowerCase().split(":")[0];
  const counts = new Map<string, number>();
  for (const r of bySource) {
    const k = sourceKey(r.source);
    counts.set(k, (counts.get(k) ?? 0) + r._count._all);
  }

  const rows: Row[] = await Promise.all(
    SOURCES.map(async (s) => ({
      ...s,
      jobsOnBoard: counts.get(s.id) ?? 0,
      usage: await readUsage(s.id),
      run: await lastRun(s.id),
    })),
  );

  const apify = await readApifyLedger();
  const [harvest, home, countries, keys, mode] = await Promise.all([
    harvestStatus(),
    getHome(prisma),
    getCountrySettings(prisma),
    sourceKeyStatus(prisma),
    getMcpMode(prisma),
  ]);
  const plan = planHarvest(home, countries.targets);
  const daily = new Set(plan.map((s) => s.script));
  const totalJobs = bySource.reduce((n, r) => n + r._count._all, 0);
  const agents = mode === "write";
  const isConnected = (s: SourceSpec) => s.access !== "key" || hasKey(keys, s.id as KeySource);
  // Connected, but the source has turned down every key it was given.
  const isRefused = (s: SourceSpec) => s.access === "key" && isConnected(s) && !keyInUse(keys[s.id as KeySource]);
  const inUse = (s: SourceSpec) => (s.access === "key" ? keyInUse(keys[s.id as KeySource]) : null);

  // A board for another country is only noise, unless it has been used here.
  const covers = (s: SourceSpec) => !s.only || (s.only === "GB" ? home.country === "GB" : isScotland(home));
  const shown = rows.filter((s) =>
    s.id === "brave2" ? Boolean(process.env.BRAVE_API_KEY_2) : covers(s) || s.jobsOnBoard > 0 || s.run,
  );
  // The app cannot see what is connected to somebody's agent, so those are not counted.
  const own = shown.filter((s) => s.access !== "agent");
  const brave = isConnected(SOURCES.find((s) => s.id === "brave")!);
  const braveKey = keyInUse(keys.brave);
  const budget = braveKey && { cap: braveKey.cap, left: braveKey.limited ? 0 : braveKey.cap - braveKey.used };

  // Anything on the board whose source is not a registered one - manual adds,
  // and older jobs from before the sources were rebuilt.
  const known = new Set(SOURCES.map((s) => s.id));
  const other = bySource
    .filter((r) => !known.has(sourceKey(r.source)))
    .sort((a, b) => b._count._all - a._count._all);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-fg">Sources</h1>
        <p className="mt-0.5 text-xs text-fg-subtle">
          Where jobs come from, how to connect each one, what it costs and how much of its free allowance is left.
        </p>
      </div>

      <HarvestPanel initial={harvest} ready={plan.length > 0} />

      <section id="keys" className="scroll-mt-20">
        <Panel title="Your keys" icon={<KeyRound size={13} className="text-accent" aria-hidden />}>
          <p className="mb-3 text-xs leading-relaxed text-fg-subtle">
            These sources give each person their own free key. Follow Get a key, copy it, and paste it here. The daily
            search skips a job board that has no key.
          </p>
          <SourceKeysForm initial={keys} country={home.country} agentKeys />
        </Panel>
      </section>

      <section id="agents" className="scroll-mt-20">
        <Panel title="Indeed, LinkedIn and others, through your agent" icon={<Plug size={13} className="text-accent" aria-hidden />}>
          <AgentSources mode={mode} brave={brave} />
        </Panel>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Sources ready" value={`${own.filter(isConnected).length} of ${own.length}`} hint={`for ${countryText(home.country)}`} />
        <Stat label="Jobs on board" value={totalJobs} />
        <Stat
          label="Web searches left"
          value={budget ? budget.left : "-"}
          hint={budget ? `of ${budget.cap} this month` : "needs a Brave key"}
          href={budget ? undefined : "#keys"}
        />
        {apify ? (
          <Stat
            label="Apify credit"
            value={`$${apify.creditUsd.toFixed(2)}`}
            /* The allowance and the period both come from the ledger, because the
               billing period is not a calendar month and the bonus credit lapses.
               A hardcoded "of $5.00 free a month" was wrong on both counts. */
            hint={`of $${apify.creditLimitUsd.toFixed(2)}, resets ${apify.periodEnd}`}
            accent={apify.creditUsd >= apify.creditLimitUsd * 0.7 ? "text-amber-300" : undefined}
          />
        ) : (
          <Stat label="Paid sources" value={shown.filter((s) => s.paid).length} hint="everything else is free" />
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {shown.map((s) => (
          <Card key={s.id} className="flex flex-col p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-fg">{s.name}</h2>
                <p className="mt-1 text-xs leading-relaxed text-fg-subtle">{s.blurb}</p>
              </div>
              <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                {s.paid && <Pill tone="todo">Costs money</Pill>}
                <State s={s} connected={isConnected(s)} refused={isRefused(s)} limited={!!inUse(s)?.limited} agents={agents} />
              </div>
            </div>

            <p className="mt-3 text-2xs leading-relaxed text-fg-subtle">
              {s.cost}
              {s.script && daily.has(s.script) && " Part of your daily search."}
            </p>

            {s.cap && s.usage && (
              <div className="mt-3 space-y-2">
                {s.cap.perMonth !== undefined && (
                  <Budget label="This month" used={inUse(s)?.used ?? s.usage.monthRequests} cap={s.cap.perMonth} />
                )}
                {s.cap.perDay !== undefined && (
                  <Budget label="Today" used={inUse(s)?.used ?? s.usage.dayRequests} cap={s.cap.perDay} />
                )}
              </div>
            )}

            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-3">
              <div>
                <div className="text-2xs uppercase tracking-wide text-fg-subtle">On the board</div>
                <div className="mt-0.5 text-lg font-semibold tabular-nums text-fg">
                  {s.jobsOnBoard}
                  <span className="ml-1 text-2xs font-normal text-fg-faint">jobs</span>
                </div>
              </div>
              <div>
                <div className="text-2xs uppercase tracking-wide text-fg-subtle">Last run</div>
                <div className="mt-0.5 text-sm text-fg-muted">
                  {s.run?.ranAt ? (
                    <>
                      {relativeDays(new Date(s.run.ranAt))}
                      {s.run.candidateCount !== null && (
                        <span className="ml-1 text-2xs text-fg-subtle">{s.run.candidateCount} found</span>
                      )}
                    </>
                  ) : (
                    <span className="text-fg-faint">never</span>
                  )}
                </div>
              </div>
            </div>

            {HAS_COMMANDS && s.command && (
              <code className="mt-3 block truncate rounded-md bg-black/30 px-2 py-1.5 text-2xs text-fg-subtle">
                {s.command}
              </code>
            )}
          </Card>
        ))}
      </div>

      {apify && apify.runs.length > 0 && (
        <Card className="p-4">
          <h2 className="text-[15px] font-semibold tracking-tight text-fg">Apify runs</h2>
          <p className="mt-0.5 text-xs text-fg-subtle">
            Recorded by hand after each run, because Apify is called through MCP and no script sees it.
          </p>
          <div className="mt-3 space-y-1.5">
            {apify.runs.slice(-8).reverse().map((r, i) => (
              <div key={i} className="flex items-center gap-3 text-xs">
                <span className="w-32 shrink-0 text-fg-subtle">{formatDateTime(new Date(r.at))}</span>
                <span className="flex-1 truncate text-fg-muted">{r.actor}</span>
                <span className="tabular-nums text-fg-subtle">{r.results} results</span>
                <span className="w-14 text-right tabular-nums text-fg-subtle">
                  ${(r.computeUnits * 0.2).toFixed(2)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {other.length > 0 && (
          <Card className="p-4">
            <h2 className="text-[15px] font-semibold tracking-tight text-fg">Other origins</h2>
            <p className="mt-0.5 text-xs text-fg-subtle">
              Jobs on the board that did not come from a registered source.
            </p>
            <div className="mt-3 space-y-1.5">
              {other.map((o) => (
                <div key={o.source} className="flex items-center justify-between text-xs">
                  <span className="text-fg-muted">{o.source}</span>
                  <span className="tabular-nums text-fg-subtle">{o._count._all}</span>
                </div>
              ))}
            </div>
          </Card>
        )}

        <Card className="p-4">
          <h2 className="text-[15px] font-semibold tracking-tight text-fg">Known dead ends</h2>
          <p className="mt-0.5 text-xs text-fg-subtle">Tried, does not work. Listed so nobody retries them.</p>
          <div className="mt-3 space-y-2">
            {DEAD_ENDS.filter((d) => !d.usOnly || home.country !== "US").map((d) => (
              <div key={d.name} className="text-xs">
                <div className="text-fg-muted">{d.name}</div>
                <div className="text-2xs leading-relaxed text-fg-faint">{d.why}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {totalJobs === 0 && (
        <EmptyState
          message="No jobs on the board yet."
          hint="Run the daily search above, then add the jobs you like from Collected adverts."
        />
      )}
    </div>
  );
}
