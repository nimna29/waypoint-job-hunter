"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { IconButton } from "@/components/ui";

/** Hides the setup banner for good; Setup stays under Settings. */
export function HideSetupButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <IconButton
      label="Hide - Setup stays under Settings"
      size="sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/settings/setup", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dismissed: true }),
        }).catch(() => null);
        router.refresh();
      }}
    >
      <X size={14} />
    </IconButton>
  );
}
