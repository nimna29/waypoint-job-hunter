"use client";

import { usePathname } from "next/navigation";
import { ArrowLeft, ChevronRight, Settings } from "lucide-react";
import { ProgressLink } from "./navigation-progress";
import { SETTINGS_PAGES } from "@/lib/settings";
import { cn } from "@/lib/utils";

/**
 * The gear in the header. Sources and Commands used to be tabs of their own;
 * since 2026-10-08 they live under Settings, which keeps the tab row for the
 * places they work in and puts the reference pages one click behind this.
 */
export function SettingsButton() {
  const active = usePathname().startsWith("/settings");
  return (
    <ProgressLink
      href="/settings"
      title="Settings - sources, commands and the guide"
      aria-label="Settings"
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-grid h-9 w-9 shrink-0 place-items-center rounded-control border transition",
        active
          ? "border-accent/40 bg-accent/10 text-accent"
          : "border-line bg-surface-2 text-fg-subtle hover:border-line-2 hover:text-fg",
      )}
    >
      <Settings size={15} aria-hidden />
    </ProgressLink>
  );
}

/**
 * Back to Settings, and where you are inside it. Renders nothing on the
 * Settings page itself, which has nowhere to go back to.
 */
export function SettingsCrumbs() {
  const pathname = usePathname();
  const page = SETTINGS_PAGES.find((p) => pathname.startsWith(p.href));
  if (!page) return null;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2">
      <ProgressLink
        href="/settings"
        className="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface-2 px-2.5 py-1 text-xs text-fg-subtle transition hover:border-line-2 hover:text-fg"
      >
        <ArrowLeft size={13} aria-hidden /> Back to settings
      </ProgressLink>
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-fg-faint">
        <ProgressLink href="/settings" className="transition hover:text-fg-muted">
          Settings
        </ProgressLink>
        <ChevronRight size={12} aria-hidden />
        <span aria-current="page" className="text-fg-muted">
          {page.title}
        </span>
      </nav>
      {/* The sibling pages, so moving from Sources to Commands is one click, not two.
          Eight of them since Setup (2026-11-22): on a narrow window the row
          scrolls sideways instead of breaking "Storage & folders" over two lines. */}
      <div className="ml-auto flex max-w-full items-center gap-1 overflow-x-auto">
        {SETTINGS_PAGES.map((p) => {
          const here = p.href === page.href;
          const Icon = p.icon;
          return (
            <ProgressLink
              key={p.href}
              href={p.href}
              aria-current={here ? "page" : undefined}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-2.5 py-1 text-xs transition",
                here ? "bg-white/[0.06] font-medium text-fg" : "text-fg-subtle hover:bg-white/[0.04] hover:text-fg-muted",
              )}
            >
              <Icon size={13} aria-hidden className={here ? "text-accent" : undefined} />
              {p.title}
            </ProgressLink>
          );
        })}
      </div>
    </div>
  );
}
