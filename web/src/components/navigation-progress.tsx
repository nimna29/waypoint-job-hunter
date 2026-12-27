"use client";

import Link from "next/link";
import { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useTransition,
} from "react";

/**
 * One place that knows whether the app is waiting on the server.
 *
 * Every page here is `force-dynamic`, so a filter change, a row click, a tab
 * and the refresh button all mean a round trip to Postgres - and until now
 * every one of them was silent. You pressed "2 weeks", nothing happened for
 * half a second, and there was no way to tell the app from a dropped click.
 *
 * Two things feed it:
 *
 *   - `run(source, fn)` for navigations this app starts itself - a filter
 *     change, a row click, the refresh button. React's `useTransition` already
 *     tracks exactly this, but a transition belongs to the component that
 *     starts it, so each one only knew about its own. This is a single
 *     transition lifted to the top of the tree.
 *
 *   - `ProgressLink` for ordinary <Link> navigations, which nothing here
 *     starts and so nothing here could see. Next reports those through
 *     `useLinkStatus`, and they are counted in alongside the transition.
 *
 * `source` says WHICH thing started it, so the refresh button can spin its own
 * icon without also spinning it every time a filter changes.
 */
type NavigationValue = {
  pending: boolean;
  source: string | null;
  run: (source: string, fn: () => void) => void;
  reportLink: (active: boolean) => void;
};

const NavigationContext = createContext<NavigationValue>({
  pending: false,
  source: null,
  // Outside the provider - do the work, just without the progress bar.
  run: (_source, fn) => fn(),
  reportLink: () => {},
});

export function useNavigation() {
  return useContext(NavigationContext);
}

export function NavigationProvider({ children }: { children: React.ReactNode }) {
  const [transitionPending, startTransition] = useTransition();
  const [source, setSource] = useState<string | null>(null);
  /* A count, not a boolean: a click can land on a second link before the first
     has settled, and a boolean would be cleared by whichever finished first. */
  const [linksPending, setLinksPending] = useState(0);

  const run = useCallback((src: string, fn: () => void) => {
    setSource(src);
    startTransition(fn);
  }, []);

  const reportLink = useCallback((active: boolean) => {
    setLinksPending((n) => Math.max(0, n + (active ? 1 : -1)));
  }, []);

  useEffect(() => {
    if (!transitionPending) setSource(null);
  }, [transitionPending]);

  /*
   * Every router.refresh() in the app goes through the transition above.
   *
   * In a production build a refresh started anywhere else fetched the new page
   * and then did not draw it until something else on screen changed, so an edit
   * looked as if it had not been saved (Next 15.5.29, found 2026-12-26; not seen
   * by the header's Refresh, which already came this way). useRouter() returns
   * the one router object every component shares, so this covers them all.
   */
  const router = useRouter();
  useEffect(() => {
    const refresh = router.refresh;
    router.refresh = () => startTransition(() => refresh());
    return () => {
      router.refresh = refresh;
    };
  }, [router]);

  const pending = transitionPending || linksPending > 0;

  return (
    <NavigationContext.Provider
      value={{
        pending,
        source: transitionPending ? source : linksPending > 0 ? "link" : null,
        run,
        reportLink,
      }}
    >
      <ProgressBar active={pending} />
      {children}
    </NavigationContext.Provider>
  );
}

/* --------------------------------------------------------------------- link */

function LinkPendingReporter() {
  const { pending } = useLinkStatus();
  const { reportLink } = useNavigation();

  useEffect(() => {
    if (!pending) return;
    reportLink(true);
    return () => reportLink(false);
  }, [pending, reportLink]);

  return null;
}

/**
 * A <Link> whose navigation shows in the progress bar.
 *
 * Identical to next/link in every other way - it is still a real anchor, so
 * middle-click, ctrl-click, "copy link address" and prefetching all behave
 * exactly as before. The reporter renders no DOM, so it cannot affect the
 * layout of whatever it sits inside.
 */
export function ProgressLink({
  children,
  ...props
}: React.ComponentProps<typeof Link>) {
  return (
    <Link {...props}>
      {children}
      <LinkPendingReporter />
    </Link>
  );
}

/* ----------------------------------------------------------------- the bar */

/**
 * Held back for 120ms before it appears. Most of these queries answer in well
 * under that against a local database, and a bar that flashes up and vanishes
 * on every click is worse than no bar - it reads as the page flickering rather
 * than as progress. Anything slow enough to be worth reporting outlives it.
 */
function ProgressBar({ active }: { active: boolean }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!active) {
      setShow(false);
      return;
    }
    const t = setTimeout(() => setShow(true), 120);
    return () => clearTimeout(t);
  }, [active]);

  if (!show) return null;

  return (
    <div
      role="progressbar"
      aria-label="Loading"
      aria-busy="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden bg-accent/15"
    >
      <div className="nav-progress-bar h-full w-2/5 rounded-full bg-accent" />
    </div>
  );
}
