import { UserRound } from "lucide-react";
import { prisma } from "@/lib/db";
import { getProfile } from "@/lib/profile";
import { ProfileForm } from "@/components/settings/profile-form";
import { LimitsForm } from "@/components/settings/limits-form";
import { getLimits } from "@/lib/limits";

export const dynamic = "force-dynamic";
export const metadata = { title: "Profile - Settings - Waypoint" };

/** Who the app belongs to - see lib/profile.ts. */
export default async function ProfileSettingsPage() {
  const [initial, limits] = await Promise.all([getProfile(prisma), getLimits(prisma)]);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-control bg-white/5 text-accent">
          <UserRound size={18} />
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-fg">Profile</h1>
          <p className="mt-0.5 text-sm text-fg-subtle">
            Your name and a one-line headline - the header shows them, and every CV and cover letter the
            app builds is named after you - and the jobs you cannot take, which never reach your board.
          </p>
        </div>
      </header>

      <ProfileForm initial={initial} />
      <LimitsForm initial={limits} />
    </div>
  );
}
