import mark from "@/assets/logo.webp";
import withName from "@/assets/logo-with-name.webp";
import { cn } from "@/lib/utils";

/*
  The Waypoint logo. Every size and icon is made from brand/ by `npm run icon`
  in desktop/ - never edit the files in assets/ by hand.
  Plain <img>: they are already the right size, and next/image would need sharp
  on the server, which the desktop app leaves out.
*/

/** The logo on its own. Decorative: the name is always written beside it. */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  return <img src={mark.src} width={size} height={size} alt="" draggable={false} className={cn("shrink-0 select-none", className)} />;
}

/** The logo with the name under it. For dark backgrounds only - "Job Hunter" is pale cyan. */
export function LogoWithName({ size = 220, className }: { size?: number; className?: string }) {
  return <img src={withName.src} width={size} height={size} alt="Waypoint - Job Hunter" draggable={false} className={cn("select-none", className)} />;
}

/**
 * The logo with a light sweeping round its compass, over a page's grey shapes
 * while it loads. It waits a moment first, so a page that opens quickly never
 * flashes it (.logo-loader in globals.css).
 */
export function LogoLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="logo-loader pointer-events-none fixed inset-0 z-30 grid place-items-center">
      <div className="logo-loader-glow grid place-items-center p-16">
        <span className="relative block">
          <Logo size={112} />
          <span aria-hidden className="logo-sweep" />
        </span>
        <span className="mt-3 text-sm text-fg-muted">{label}</span>
      </div>
    </div>
  );
}
