"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";

import { ScrollTrigger } from "@/components/animations/gsap/core";

function Sync() {
  const pathname = usePathname();
  const measured = useRef(pathname);
  useEffect(() => {
    // Only on a real path change: on first load the triggers were just
    // measured, and a refresh would interrupt a smooth (anchor) scroll.
    if (measured.current === pathname) return;
    measured.current = pathname;
    // Triggers in the persistent layout (the footer) keep positions measured
    // on the previous page; re-measure once the new page has painted.
    // refresh() records the scroll position and restores it afterwards, so it
    // must run after RouteScrollReset (a layout effect, so it always does) or
    // it would pull the new page back down to the old position.
    const frame = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
  return null;
}

/**
 * Keeps ScrollTrigger positions correct across client-side navigations.
 * Inside Suspense because `usePathname` is request data on dynamic routes.
 */
export function ScrollTriggerSync() {
  return (
    <Suspense fallback={null}>
      <Sync />
    </Suspense>
  );
}
