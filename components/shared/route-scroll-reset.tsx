"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useRef } from "react";

/** Scroll position of each history entry, keyed by its Navigation API key. */
const positions = new Map<string, number>();

const getNavigation = () => ("navigation" in window ? window.navigation : undefined);

const jumpTo = (top: number) => window.scrollTo({ top, left: 0, behavior: "instant" });

const USER_SCROLL_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/**
 * Returns to `top`. A page that streams in (loading.tsx) may still be too
 * short to scroll that far, so keep retrying as it grows, for up to 2 s, and
 * stop the moment the shopper scrolls or interacts. Returns a cleanup.
 */
function restore(top: number) {
  const root = document.documentElement;
  const reachable = () => root.scrollHeight - window.innerHeight >= top - 2;
  jumpTo(top);
  if (reachable()) return () => {};

  const observer = new ResizeObserver(() => {
    jumpTo(top);
    if (reachable()) stop();
  });
  const timeout = window.setTimeout(() => stop(), 2000);
  function stop() {
    observer.disconnect();
    window.clearTimeout(timeout);
    for (const type of USER_SCROLL_EVENTS) window.removeEventListener(type, stop);
  }
  observer.observe(document.body);
  for (const type of USER_SCROLL_EVENTS) {
    window.addEventListener(type, stop, { passive: true, once: true });
  }
  return stop;
}

function Reset() {
  const pathname = usePathname();
  const previous = useRef(pathname);
  // Set when the browser's back/forward buttons cause the path change.
  const poppedTo = useRef<string | null>(null);

  // Next.js renders the new page synchronously inside its own popstate
  // listener, so a plain popstate listener here would hear about Back too
  // late. The Navigation API's `navigate` event fires before popstate and
  // before anything on the page changes; the capture-phase popstate listener
  // (which runs ahead of Next's) covers browsers without it.
  useEffect(() => {
    const navigation = getNavigation();
    // Remember where the shopper is on the current entry. Must happen before
    // Next touches the page: for a link click Next swaps the page and moves
    // the scroll *before* pushing history, so a "push" navigate event is too
    // late. A capture-phase click (also fired by Enter on a link) is early
    // enough, as is a "traverse" navigate event (Back/Forward).
    const remember = () => {
      const key = navigation?.currentEntry?.key;
      if (key) positions.set(key, window.scrollY);
    };
    const onNavigate = (event: NavigateEvent) => {
      if (event.navigationType !== "traverse") return;
      remember();
      poppedTo.current = new URL(event.destination.url).pathname;
    };
    const onPopState = () => {
      poppedTo.current = window.location.pathname;
    };
    navigation?.addEventListener("navigate", onNavigate);
    document.addEventListener("click", remember, { capture: true });
    window.addEventListener("popstate", onPopState, { capture: true });
    return () => {
      navigation?.removeEventListener("navigate", onNavigate);
      document.removeEventListener("click", remember, { capture: true });
      window.removeEventListener("popstate", onPopState, { capture: true });
    };
  }, []);

  // Layout effect: runs before paint, so the wrong position never flashes.
  useLayoutEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    const backOrForward = poppedTo.current === pathname;
    poppedTo.current = null;

    if (backOrForward) {
      // The browser can't restore this itself: Next records the history entry
      // after the page has already moved, so it would save the wrong spot.
      const key = getNavigation()?.currentEntry?.key;
      const saved = key ? positions.get(key) : undefined;
      if (saved === undefined) return;
      return restore(saved);
    }

    // `#anchor` links scroll to their target.
    if (window.location.hash) return;
    jumpTo(0);
  }, [pathname]);

  return null;
}

/**
 * Opens every newly visited page at the top, and puts Back/Forward where the
 * shopper left off. Next.js keeps the scroll position whenever part of the
 * new page is already in the viewport, so leaving a long page from its footer
 * used to land near the bottom of the next one. Only path changes count:
 * filters, sorting and variant picks (search params) leave the scroll alone.
 * "instant" beats the page's `scroll-behavior: smooth`. Inside Suspense
 * because `usePathname` is request data on dynamic routes.
 */
export function RouteScrollReset() {
  return (
    <Suspense fallback={null}>
      <Reset />
    </Suspense>
  );
}
