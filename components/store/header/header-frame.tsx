"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Sticky header shell that switches to a compact state after the page
 * scrolls. Uses a passive listener + rAF; it never controls scrolling.
 */
export function HeaderFrame({ children }: { children: React.ReactNode }) {
  const [scrolled, setScrolled] = useState(false);
  const frame = useRef(0);

  useEffect(() => {
    const update = () => {
      frame.current = 0;
      setScrolled(window.scrollY > 24);
    };
    const onScroll = () => {
      if (!frame.current) frame.current = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame.current) cancelAnimationFrame(frame.current);
    };
  }, []);

  return (
    <header
      data-scrolled={scrolled || undefined}
      className="group/header sticky top-0 z-40 border-b border-transparent bg-background/95 pt-[env(safe-area-inset-top)] transition-[border-color,box-shadow] duration-300 data-scrolled:border-border data-scrolled:shadow-[0_8px_24px_-20px_rgb(24_24_23/0.35)] supports-[backdrop-filter]:bg-background/85 supports-[backdrop-filter]:backdrop-blur-md"
    >
      {children}
    </header>
  );
}
