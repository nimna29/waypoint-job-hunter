"use client";

import { useEffect, useState } from "react";
import { FileUser, Scale, ShieldCheck, Wrench } from "lucide-react";

type Status = {
  present: boolean;
  /** "template": nothing built yet, so this is the CV they uploaded in Setup. */
  source: "built" | "template" | null;
  filename: string;
  recipe: string;
  bytes: number;
  at: string | null;
};

/**
 * The two general CVs. "dev" leads with software development; "cyber", added
 * 2026-09-30, leads with security operations, penetration
 * testing and risk for security roles.
 */
const VARIANTS = {
  dev: {
    label: "General CV",
    Icon: FileUser,
    use: "Send this one in outreach and to job boards for development roles.",
  },
  cyber: {
    label: "Cyber CV",
    Icon: ShieldCheck,
    use: "Send this one for security analyst, SOC, penetration testing and information risk roles.",
  },
  balanced: {
    label: "Balanced CV",
    Icon: Scale,
    use: "Send this one when the role is not known - a referral or a speculative approach. Development and security in equal measure.",
  },
  other: {
    label: "Other CV",
    Icon: Wrench,
    use: "Send this one for warehouse, production, machining and workshop roles - the Other jobs side.",
  },
} as const;

function age(iso: string | null) {
  if (!iso) return null;
  const days = (Date.now() - new Date(iso).getTime()) / 86_400_000;
  if (days < 1) return "today";
  if (days < 30) return `${Math.round(days)}d old`;
  return `${Math.round(days / 30)}mo old`;
}

/**
 * Download the general CV.
 *
 * Every other CV button in this app is attached to a job, because it was written
 * for that advert. This one is not: it is the untailored CV they send to a hiring
 * manager they have approached directly, uploads to a job board, or hands over when
 * someone simply asks for their CV. It has no ATS score for the same reason - a
 * score only means something measured against a specific posting.
 *
 * It renders nothing at all until the file has been built, so the header never
 * offers a download that would 404.
 */
export function GeneralCvButton({ variant = "dev" }: { variant?: keyof typeof VARIANTS }) {
  const [status, setStatus] = useState<Status | null>(null);
  const { label, Icon, use } = VARIANTS[variant];

  useEffect(() => {
    fetch(`/api/general-cv?variant=${variant}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setStatus)
      .catch(() => {
        /* the button is a convenience; a failure here is not worth shouting about */
      });
  }, [variant]);

  if (!status?.present) return null;

  const built = age(status.at);

  return (
    <a
      href={`/api/general-cv?variant=${variant}&download`}
      title={
        status.source === "template"
          ? `${status.filename} - the CV you uploaded in Setup, as it is. Tailored CVs live on their own job.`
          : `${status.filename} - the untailored CV, built ${built} from profile/${status.recipe}.\n` +
            `${use} Tailored CVs live on their own job.`
      }
      className="flex h-9 items-center gap-2 rounded-control border border-line bg-surface-2 px-3 text-xs font-medium text-fg-subtle transition hover:border-line-2 hover:text-fg"
    >
      <Icon size={12} />
      {label}
      {built && <span className="text-2xs tabular-nums text-fg-faint">{built}</span>}
    </a>
  );
}
