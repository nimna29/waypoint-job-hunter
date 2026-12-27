import fs from "fs";
import { Compass } from "lucide-react";
import { prisma } from "@/lib/db";
import { getProfile } from "@/lib/profile";
import { getHome } from "@/lib/home";
import { cvTemplateInfo } from "@/lib/paths";
import { pathsReport } from "@/lib/paths-report";
import { listProviders } from "@/lib/llm/providers";
import { readSetupFile, setupStatus } from "@/lib/setup";
import type { StepId } from "@/lib/setup-shared";
import { SetupWizard } from "@/components/settings/setup-wizard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Setup - Settings - Waypoint" };

const STEP_IDS = ["you", "search", "cv", "evidence", "rules", "other", "voice", "ai", "backups", "done"] as const;

/**
 * Settings > Setup - the first run, step by step (components/settings/setup-wizard.tsx).
 * Added 2026-11-22. Opens at ?step=<id>, else at the first step not yet done.
 */
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const [sp, status, profile, home, providers, evidence, rules, other, voice] = await Promise.all([
    searchParams,
    setupStatus(),
    getProfile(prisma),
    getHome(prisma),
    listProviders().catch(() => []),
    readSetupFile("evidence"),
    readSetupFile("rules"),
    readSetupFile("other"),
    readSetupFile("voice"),
  ]);
  const template = cvTemplateInfo();
  const asked = STEP_IDS.find((s) => s === sp.step);
  const firstOpen = (STEP_IDS.slice(0, -1) as StepId[]).find((s) => !status.done[s]) ?? "done";

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <Compass size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Setup</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            Tell the app who you are and what you are looking for. Every step can be skipped and changed
            later; the more of it you fill in, the better the AI&apos;s scores and writing get.
          </p>
        </div>
      </header>

      <SetupWizard
        status={status}
        profile={profile}
        home={home}
        files={{
          evidence: { text: evidence.text, source: evidence.source },
          rules: { text: rules.text, source: rules.source },
          other: { text: other.text, source: other.source },
          voice: { text: voice.text, source: voice.source },
        }}
        template={{ path: template.path, exists: fs.existsSync(template.path) }}
        providers={providers.map((p) => ({
          id: p.id,
          name: p.name,
          model: p.model,
          local: p.local,
          contextWindow: p.contextWindow,
          usable: p.enabled && (p.hasKey || p.local),
        }))}
        paths={pathsReport()}
        initialStep={asked ?? firstOpen}
      />
    </div>
  );
}
