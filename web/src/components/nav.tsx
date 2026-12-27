"use client";

import { usePathname } from "next/navigation";
import { ProgressLink } from "./navigation-progress";
import {
  LayoutDashboard, FileText, Users, Mic, Languages, GraduationCap, BookOpenText, Plane, MessagesSquare,
} from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  /* Jobs Abroad (2026-11-02): the same board, for IT roles outside the UK that
     come with a work-permit route. Next to the dashboard because it is a board. */
  { href: "/abroad", label: "Abroad", icon: Plane },
  { href: "/pipeline", label: "Pipeline", icon: FileText },
  /* The people half of the search. The board is what they send; this is who they
     speaks to, and a referral is worth fifteen applications. */
  { href: "/network", label: "Network", icon: Users },
  /* The deep dive on a company, an event or an interview. Next to the network
     because a dossier is usually about the place the people work, and it links
     out to them, to the jobs and to the certificates. */
  { href: "/research", label: "Research", icon: BookOpenText },
  /* The two speaking tracks. Separate tabs rather than one Practice tab with a
     switch inside it, because they are used at different moments: interview
     prep the night before, general English on any ordinary day. */
  /* The two-year certification plan - what to study while the IT
     and development applications are the ones being sent. It sits next to the
     network because both are about the parts of a career that a job board
     cannot see. */
  { href: "/certifications", label: "Certs", icon: GraduationCap },
  { href: "/practice/interview", label: "Interviews", icon: Mic },
  { href: "/practice/general", label: "English", icon: Languages },
  /* The AI chat (2026-11-08): any model they connect under Settings - AI models,
     with their profile and, from a job page, the job as its context. Last, so
     the tabs they already know by position stay where they were. */
  { href: "/chat", label: "Chat", icon: MessagesSquare },
  /* Sources and Commands were tabs here until 2026-10-08. They are reference
     pages rather than places to work, so they moved under Settings - the gear
     at the right of the header (components/settings-nav.tsx). */
];

/**
 * The tabs, with the current one marked.
 *
 * Narrow screens - 2026-11-09, their words: "the top menu is not responsive".
 * Nine labelled tabs need about 800px, and with the logo and the buttons on the
 * right the header was wider than any window under ~1450px, so EVERY page
 * scrolled sideways on a laptop or a tablet. Under 1280px the tabs are icons,
 * with the current one still named so they always know where they are; the label
 * stays in the accessibility tree (sr-only) and in the tooltip.
 *
 * The header had no active state at all: three identical grey links, so the
 * only way to know which page you were on was to read the heading underneath.
 * `aria-current="page"` carries the same fact to a screen reader, and the
 * underline survives when colour alone is not available.
 */
export function Nav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Main" className="flex min-w-0 items-center gap-0.5">
      {TABS.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <ProgressLink
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            title={label}
            className={cn(
              "relative flex shrink-0 items-center gap-1.5 rounded-control px-2.5 py-1.5 text-base transition",
              active
                ? "bg-white/[0.06] font-medium text-fg"
                : "text-fg-subtle hover:bg-white/[0.04] hover:text-fg-muted",
            )}
          >
            <Icon size={15} aria-hidden className={cn("shrink-0", active && "text-accent")} />
            <span className={active ? "whitespace-nowrap" : "sr-only xl:not-sr-only xl:whitespace-nowrap"}>{label}</span>
            {active && (
              <span
                aria-hidden
                className="absolute inset-x-2.5 -bottom-[13px] h-0.5 rounded-full bg-accent"
              />
            )}
          </ProgressLink>
        );
      })}
    </nav>
  );
}
