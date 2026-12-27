import fs from "fs";
import { prisma } from "@/lib/db";
import { getHome } from "@/lib/home";
import { cvTemplateInfo, readLocalSettings } from "@/lib/paths";
import { getProfile } from "@/lib/profile";
import { sourceKeyStatus } from "@/lib/source-keys";
import { WelcomeFlow } from "@/components/welcome/welcome-flow";

export const dynamic = "force-dynamic";
export const metadata = { title: "Welcome - Waypoint" };

/**
 * The first-run screen - 2026-12-25: "the 1st setup your app screen when user
 * 1st launch the app". The dashboard sends an unused database here
 * (needsWelcome in lib/setup.ts). It asks only what the app cannot work
 * without; the rest is Settings > Setup, which saves to the same places.
 */
export default async function WelcomePage() {
  const [home, profile, keys] = await Promise.all([getHome(prisma), getProfile(prisma), sourceKeyStatus(prisma)]);
  return (
    <WelcomeFlow
      home={home}
      profile={profile}
      keys={keys}
      hasCv={fs.existsSync(cvTemplateInfo().path)}
      harvestAt={readLocalSettings().harvestAt ?? null}
    />
  );
}
