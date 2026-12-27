import type { CertTrack } from "@prisma/client";
import { TRACK_META, demandBand, demandLabel, topDemandTrack, type DemandByTrack } from "@/lib/certs";
import { cn } from "@/lib/utils";

/**
 * How often employers name this certificate, drawn as four blocks.
 *
 * Not a percentage bar, and the reason matters. The biggest share in the
 * September 2026 scan was CompTIA Security+ at 1.6% of 4,964 adverts, because
 * most adverts name no certificate at all. A 1.6% bar reads as "nobody wants
 * this", when in fact it was the most requested certificate in the corpus by
 * a factor of two. So the blocks are a band, and the honest raw count sits
 * next to them where it cannot be misread.
 */
export function DemandBar({
  adverts,
  byTrack,
  countable,
  className,
  showLabel = true,
}: {
  adverts: number;
  byTrack?: DemandByTrack | null;
  countable: boolean;
  className?: string;
  showLabel?: boolean;
}) {
  const band = countable ? demandBand(adverts) : 0;
  const top = countable ? topDemandTrack(byTrack) : null;

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex gap-0.5" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn(
              "h-1.5 w-3 rounded-full transition",
              i <= band ? bandColour(band) : "bg-white/[0.07]",
            )}
          />
        ))}
      </div>
      {showLabel && (
        <span className="text-2xs text-fg-faint">
          {demandLabel(adverts, countable)}
          {top ? ` · mostly ${TRACK_META[top as CertTrack].short.toLowerCase()} roles` : ""}
        </span>
      )}
    </div>
  );
}

function bandColour(band: number) {
  if (band >= 4) return "bg-emerald-400";
  if (band === 3) return "bg-sky-400";
  if (band === 2) return "bg-amber-400";
  return "bg-zinc-500";
}
