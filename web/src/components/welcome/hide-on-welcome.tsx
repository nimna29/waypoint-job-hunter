"use client";

import { usePathname } from "next/navigation";

/** The header leads to pages that are empty before setup, so the first-run screen has none. */
export function HideOnWelcome({ children }: { children: React.ReactNode }) {
  return usePathname() === "/welcome" ? null : <>{children}</>;
}
