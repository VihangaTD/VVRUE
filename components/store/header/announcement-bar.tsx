"use client";

import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

import { EASE_OUT_EXPO } from "@/components/animations/easing";
import type { ChromeAnnouncement } from "@/lib/storefront/chrome";

const ROTATE_MS = 5000;

const subscribeNothing = () => () => {};

const controlClass =
  "grid size-7 shrink-0 place-items-center text-foreground/70 transition-colors hover:text-foreground focus-visible:outline-offset-0";

/**
 * Slim promotional strip driven by ANNOUNCEMENT_BAR banners. Messages rotate
 * every 5s with a short slide; rotation pauses on hover/focus, can be paused
 * explicitly (WCAG 2.2.2), and never auto-advances under reduced motion.
 */
export function AnnouncementBar({ items }: { items: ChromeAnnouncement[] }) {
  // The OS setting is only known in the browser: hydrate with the server's
  // assumption (motion allowed), then apply it, so the markup matches.
  const hydrated = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  const reduced = useReducedMotion() === true && hydrated;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [manual, setManual] = useState(false);

  const count = items.length;
  const autoplay = count > 1 && !reduced && !paused && !hovered;

  useEffect(() => {
    if (!autoplay) return;
    const timer = window.setTimeout(() => setIndex((value) => (value + 1) % count), ROTATE_MS);
    return () => window.clearTimeout(timer);
  }, [autoplay, count, index]);

  const current = items[index % Math.max(count, 1)];
  if (!current) return null;

  const go = (delta: number) => {
    setManual(true);
    setIndex((value) => (value + delta + count) % count);
  };

  return (
    <section
      aria-label="Announcements"
      aria-roledescription="carousel"
      className="dark relative z-50 bg-background text-foreground"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      <div className="mx-auto flex h-9 max-w-[90rem] items-center gap-1 px-2 sm:px-4">
        {count > 1 ? (
          <button
            type="button"
            className={controlClass}
            onClick={() => go(-1)}
            aria-label="Previous announcement"
          >
            <ChevronLeft aria-hidden="true" className="size-3.5" />
          </button>
        ) : null}

        <div
          className="eyebrow relative flex h-full min-w-0 flex-1 items-center justify-center overflow-hidden text-center text-[0.75rem] tracking-[0.08em] sm:text-[0.8125rem] sm:tracking-label"
          aria-live={manual || !autoplay ? "polite" : "off"}
          aria-atomic="true"
        >
          <AnimatePresence mode="wait" initial={false}>
            <m.p
              key={current.id}
              className="flex items-center gap-3 truncate px-2"
              initial={{ y: "100%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "-100%", opacity: 0 }}
              transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
              aria-roledescription="slide"
              aria-label={count > 1 ? `${(index % count) + 1} of ${count}` : undefined}
            >
              <span className="truncate">{current.message}</span>
              {current.linkHref ? (
                <Link
                  href={current.linkHref}
                  className="shrink-0 underline decoration-1 underline-offset-4 transition-colors hover:text-highlight"
                >
                  {current.linkLabel ?? "Shop now"}
                </Link>
              ) : null}
            </m.p>
          </AnimatePresence>
        </div>

        {count > 1 ? (
          <>
            <button
              type="button"
              className={controlClass}
              onClick={() => go(1)}
              aria-label="Next announcement"
            >
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </button>
            {/* Rendered unconditionally so server and client markup match. */}
            <button
              type="button"
              className={controlClass}
              onClick={() => setPaused((value) => !value)}
              aria-label={paused ? "Resume announcements" : "Pause announcements"}
              aria-pressed={paused}
            >
              {paused ? (
                <Play aria-hidden="true" className="size-3" />
              ) : (
                <Pause aria-hidden="true" className="size-3" />
              )}
            </button>
          </>
        ) : null}
      </div>
    </section>
  );
}
