import { ArrowRight, Compass } from "lucide-react";
import { ProgressLink } from "@/components/navigation-progress";
import { buttonClass } from "@/components/ui";
import { setupStatus } from "@/lib/setup";
import { HideSetupButton } from "./setup-banner-hide";

/**
 * The dashboard's pointer to Settings > Setup, until every step is done or the
 * user hides it. Added 2026-11-22. A fresh install opens on an empty board; this
 * says where to begin instead of leaving them to find the gear icon.
 */
export async function SetupBanner() {
  const status = await setupStatus().catch(() => null);
  if (!status || status.complete || status.dismissed) return null;
  const fresh = status.count <= 1;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 rounded-panel border border-accent/30 bg-accent/5 px-4 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-control bg-accent/15 text-accent">
        <Compass size={17} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-fg">{fresh ? "Welcome to Waypoint" : "Finish setting up Waypoint"}</p>
        <p className="text-xs text-fg-subtle">
          {fresh
            ? "A few minutes now - your CV, what you can apply for, an AI model - and the scores and writing are about you."
            : `${status.count} of ${status.total} steps done.`}
        </p>
      </div>
      <ProgressLink href="/settings/setup" className={buttonClass("primary")}>
        {fresh ? "Start setup" : "Continue setup"} <ArrowRight size={14} aria-hidden />
      </ProgressLink>
      <HideSetupButton />
    </div>
  );
}
