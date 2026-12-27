import { ProgressLink } from "./navigation-progress";
import { FileWarning } from "lucide-react";
import { cn } from "@/lib/utils";
import { fitBand } from "@/lib/constants";
import type { Status, WorkMode, LinkCheck } from "@prisma/client";
import { STATUS_META, WORK_MODE_META, LINK_CHECK_META, needsPdf as needsPdfFor } from "@/lib/constants";

/* ---------------------------------------------------------------- buttons */

/**
 * One button system for the whole app.
 *
 * Every button used to carry its own class string, which is how the same
 * weight of action ended up looking eight different ways: "Add job manually"
 * and "Open job post" were solid sky, "Archive" and "Re-check" were outlined,
 * "Cancel" was bare text, and each had its own padding and font size. A reader
 * cannot learn what a button means if its appearance is decided per file.
 *
 * Four intents, and they are the whole vocabulary:
 *   primary    the one action a screen exists for. At most one per view.
 *   secondary  a real action, offered alongside - outlined.
 *   ghost      dismissals and low-stakes toggles - no border until hovered.
 *   danger     destructive, and it looks it.
 */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "dangerGhost";
type Size = "sm" | "md" | "lg";

const VARIANT: Record<Variant, string> = {
  primary:
    "bg-accent text-[#06121f] font-semibold hover:bg-accent-soft shadow-sm shadow-accent/20",
  secondary:
    "bg-surface-2 text-fg-muted ring-1 ring-inset ring-line hover:bg-surface-3 hover:text-fg hover:ring-line-2",
  ghost: "text-fg-subtle hover:bg-white/5 hover:text-fg",
  danger: "bg-red-500 text-white font-semibold hover:bg-red-400",
  dangerGhost:
    "text-fg-subtle ring-1 ring-inset ring-line hover:bg-red-500/10 hover:text-red-300 hover:ring-red-500/40",
};

const SIZE: Record<Size, string> = {
  sm: "h-7 gap-1.5 px-2.5 text-2xs",
  md: "h-8 gap-1.5 px-3 text-xs",
  lg: "h-9 gap-2 px-3.5 text-base",
};

/** The class string on its own, for the places that need an <a> or a <label>. */
export function buttonClass(variant: Variant = "secondary", size: Size = "md", className?: string) {
  return cn(
    "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-control font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
    VARIANT[variant],
    SIZE[size],
    className,
  );
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button type="button" className={buttonClass(variant, size, className)} {...props} />;
}

/**
 * A button with nothing in it but an icon.
 *
 * `label` is required and becomes both the tooltip and the accessible name,
 * because an icon-only button with neither is silent to a screen reader and a
 * guess to everyone else. Several already shipped that way - the pin toggle,
 * the attachment delete, the pipeline collapse arrow.
 */
export function IconButton({
  label,
  variant = "ghost",
  size = "md",
  className,
  children,
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> & {
  label: string;
  variant?: Variant;
  size?: Size;
}) {
  const box = size === "sm" ? "h-7 w-7" : size === "lg" ? "h-9 w-9" : "h-8 w-8";
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-control transition disabled:cursor-not-allowed disabled:opacity-50",
        VARIANT[variant],
        box,
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------- chips */

export function Chip({
  children,
  className,
  title,
}: {
  children: React.ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-chip px-1.5 py-0.5 text-2xs font-medium ring-1 ring-inset",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatusChip({ status }: { status: Status }) {
  const m = STATUS_META[status];
  return (
    <Chip className={m.chip}>
      <span className={cn("h-1.5 w-1.5 rounded-full", m.dot)} />
      {m.label}
    </Chip>
  );
}

export function WorkModeChip({ mode }: { mode: WorkMode }) {
  const m = WORK_MODE_META[mode];
  return <Chip className={m.chip}>{m.label}</Chip>;
}

/**
 * Says out loud that a posting could not be read, and what to do about it.
 * Rendered nowhere when the link was fine - a green "worked" badge on every
 * healthy row would bury the handful that actually need attention.
 */
export function LinkCheckChip({
  check,
  note,
  description,
  size = "sm",
}: {
  check: LinkCheck;
  note?: string | null;
  /** When the description is already in hand, a blocked link costs nothing. */
  description?: string | null;
  size?: "sm" | "md";
}) {
  const m = LINK_CHECK_META[check];
  if (check === "OK" || check === "NOT_CHECKED") return null;
  if (m.needsPdf && !needsPdfFor({ linkCheck: check, description })) return null;
  return (
    <Chip className={cn(m.chip, size === "md" && "px-2 py-1 text-xs")} title={note ?? m.hint}>
      {m.needsPdf && <FileWarning size={11} />}
      {size === "md" ? m.label : m.short}
    </Chip>
  );
}

/** The fit score, the single most important number in the table. */
export function FitScore({
  score,
  provisional,
  size = "md",
}: {
  score: number | null;
  provisional?: boolean;
  size?: "sm" | "md";
}) {
  const band = fitBand(score);
  return (
    <span
      title={`${band.label}${provisional ? " · provisional (scored without full description)" : ""}`}
      className={cn(
        "inline-flex items-baseline gap-1 rounded-chip font-semibold ring-1 ring-inset tabular-nums",
        band.chip,
        size === "md" ? "px-2 py-1 text-sm" : "px-1.5 py-0.5 text-2xs",
      )}
    >
      {score == null ? "-" : score.toFixed(1)}
      {score != null && <span className="text-2xs font-normal opacity-70">/10</span>}
      {provisional && <span className="text-2xs opacity-80">?</span>}
    </span>
  );
}

/* --------------------------------------------------------------- skeletons */

/**
 * A grey block standing in for content that has not arrived.
 *
 * It is always given the size of the thing it replaces, so the page does not
 * jump when the real content lands - a skeleton that is the wrong height is a
 * layout shift with extra steps.
 */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-chip bg-white/[0.055]", className)} />;
}

/**
 * The loading form of the whole board: eight stat tiles, the filter bar, and a
 * table of rows. Used by the dashboard's loading.tsx and by the Suspense
 * fallback around the filter bar, so the two cannot drift apart.
 */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-panel border border-line bg-surface">
      <div className="flex gap-3 border-b border-line bg-surface-2/70 px-3 py-2.5">
        <Skeleton className="h-3 w-10" />
        <Skeleton className="h-3 w-24" />
        <Skeleton className="ml-auto h-3 w-16" />
      </div>
      {/* The widths mirror the real columns in job-table.tsx, so the content
          lands where the grey bars already were rather than jumping sideways. */}
      <div className="divide-y divide-line/60">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-3.5">
            <Skeleton className="h-6 w-[52px] shrink-0" />
            <div className="min-w-0 flex-1 space-y-1.5">
              {/* Varied widths - a column of identical bars reads as a pattern,
                  not as text that is on its way. */}
              <Skeleton className={cn("h-3.5", i % 3 === 0 ? "w-2/3" : i % 3 === 1 ? "w-4/5" : "w-1/2")} />
              <Skeleton className="h-2.5 w-14" />
            </div>
            <Skeleton className="h-3 w-[130px] shrink-0" />
            <Skeleton className="h-3 w-[120px] shrink-0" />
            <Skeleton className="h-5 w-[62px] shrink-0" />
            <Skeleton className="h-3 w-[76px] shrink-0" />
            <Skeleton className="h-3 w-[74px] shrink-0" />
            <Skeleton className="h-3 w-[50px] shrink-0" />
            <Skeleton className="h-5 w-[74px] shrink-0" />
            <Skeleton className="h-7 w-[230px] shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function StatsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 xl:grid-cols-11">
      {Array.from({ length: 11 }).map((_, i) => (
        <div key={i} className="rounded-control border border-line bg-surface px-3.5 py-2.5">
          <Skeleton className="h-2.5 w-16" />
          <Skeleton className="mt-2 h-6 w-10" />
          <Skeleton className="mt-1.5 h-2.5 w-20" />
        </div>
      ))}
    </div>
  );
}

export function FilterBarSkeleton() {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-panel border border-line bg-surface px-3 py-2.5">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-8 w-28" />
      <Skeleton className="h-8 w-32" />
      <Skeleton className="h-8 w-28" />
      <Skeleton className="ml-auto h-8 w-24" />
      <Skeleton className="h-8 w-32" />
    </div>
  );
}

/* ------------------------------------------------------------------ panels */

export function Card({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-panel border border-line bg-surface", className)}>{children}</div>
  );
}

/**
 * A card with a titled header.
 *
 * The job page had five sidebar cards and each drew its own heading with its
 * own margin, so none of them lined up. This is that heading, once.
 */
export function Panel({
  title,
  icon,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  icon?: React.ReactNode;
  /** A button or link pinned to the right of the title. */
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <div className="flex min-h-[2.75rem] items-center justify-between gap-3 border-b border-line px-4 py-2">
        <h2 className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
          {icon}
          {title}
        </h2>
        {action}
      </div>
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </Card>
  );
}

export function SectionTitle({
  title,
  count,
  blurb,
  accent,
}: {
  title: string;
  count: number;
  blurb?: string;
  accent?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 className={cn("text-[15px] font-semibold tracking-tight", accent)}>{title}</h2>
      <span className="rounded-chip bg-white/5 px-1.5 py-0.5 text-2xs tabular-nums text-fg-subtle">
        {count}
      </span>
      {blurb && <span className="text-xs text-fg-faint">{blurb}</span>}
    </div>
  );
}

export function EmptyState({
  message,
  hint,
  icon,
  action,
}: {
  message: string;
  hint?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-panel border border-dashed border-line px-5 py-10 text-center">
      {icon && <div className="mb-2 flex justify-center text-fg-faint">{icon}</div>}
      <p className="text-base text-fg-muted">{message}</p>
      {hint && <p className="mx-auto mt-1 max-w-md text-xs text-fg-faint">{hint}</p>}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

/**
 * One figure from the top of a page.
 *
 * `href` turns the whole tile into a link, which is what a counter should be
 * whenever there is a list behind it - "3 assignments" is only useful if it
 * gets you to the three.
 */
export function Stat({
  label,
  value,
  hint,
  accent,
  href,
  active,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  accent?: string;
  href?: string;
  /** The filter this tile represents is the one currently applied. */
  active?: boolean;
}) {
  const body = (
    <>
      <div className="text-2xs font-medium uppercase tracking-[0.06em] text-fg-subtle">{label}</div>
      <div className={cn("mt-0.5 text-xl font-semibold tabular-nums text-fg", accent)}>{value}</div>
      {hint && <div className="text-2xs text-fg-faint">{hint}</div>}
    </>
  );

  const shell = cn(
    "block rounded-control border bg-surface px-3.5 py-2.5 transition",
    active ? "border-accent/60 ring-1 ring-inset ring-accent/30" : "border-line",
    href && "hover:border-line-2 hover:bg-surface-2",
  );

  if (!href) return <div className={shell}>{body}</div>;

  return (
    <ProgressLink href={href} className={shell} aria-current={active ? "page" : undefined}>
      {body}
    </ProgressLink>
  );
}
