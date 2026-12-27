import { ProgressLink } from "./navigation-progress";
import { cn } from "@/lib/utils";

/** A row of filter links with counts - the Apply next region switch, Jobs
 *  Abroad's country and kind-of-work filters, and the places on Collected adverts. Links rather than buttons, like
 *  the tiles: the choice lives in the URL, so it survives a refresh. */
export function ChipNav({
  label,
  items,
}: {
  label: string;
  items: { key: string; text: string; count: number; href: string; on: boolean }[];
}) {
  return (
    <nav
      aria-label={label}
      className="flex w-fit flex-wrap items-center gap-0.5 rounded-control border border-line bg-surface-2 p-0.5"
    >
      {items.map((i) => (
        <ProgressLink
          key={i.key}
          href={i.href}
          aria-current={i.on ? "page" : undefined}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-medium ring-1 ring-inset transition",
            i.on ? "bg-accent/15 text-fg ring-accent/40" : "text-fg-subtle ring-transparent hover:text-fg",
          )}
        >
          {i.text}
          <span
            className={cn(
              "grid h-4 min-w-4 place-items-center rounded-full px-1 text-2xs tabular-nums",
              i.on ? "bg-black/25" : "bg-white/[0.06] text-fg-faint",
            )}
          >
            {i.count}
          </span>
        </ProgressLink>
      ))}
    </nav>
  );
}
