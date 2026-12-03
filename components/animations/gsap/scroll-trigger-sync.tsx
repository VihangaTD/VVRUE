"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect } from "react";

import { ScrollTrigger } from "@/components/animations/gsap/core";

function Sync() {
  const pathname = usePathname();
  useEffect(() => {
    // Triggers in the persistent layout (the footer) keep positions measured
    // on the previous page; re-measure once the new page has painted.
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
