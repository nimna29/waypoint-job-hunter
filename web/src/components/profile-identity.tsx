"use client";

import { useEffect, useState } from "react";

/**
 * The name and headline at the right of the header, from Settings > Profile.
 * Fetched in the browser rather than read in the root layout: a database read
 * there would run while `next build` prerenders the static pages, with no
 * database to read from.
 */
export function ProfileIdentity() {
  const [text, setText] = useState("");
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/settings/profile")
        .then((r) => (r.ok ? r.json() : null))
        .then((p: { name?: string; headline?: string } | null) => {
          if (live && p) setText([p.name, p.headline].filter(Boolean).join(" · "));
        })
        .catch(() => {});
    load();
    window.addEventListener("jh-profile-changed", load);
    return () => {
      live = false;
      window.removeEventListener("jh-profile-changed", load);
    };
  }, []);
  if (!text) return null;
  return <span className="hidden truncate text-xs text-fg-faint 2xl:inline">{text}</span>;
}
