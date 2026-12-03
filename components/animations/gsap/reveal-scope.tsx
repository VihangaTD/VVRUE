"use client";

import { useRef } from "react";

import {
  EASE,
  MEDIA,
  REVEAL_START,
  ScrollTrigger,
  gsap,
  useGSAP,
} from "@/components/animations/gsap/core";

type RevealScopeProps = React.HTMLAttributes<HTMLElement> & {
  as?: "div" | "section" | "footer" | "header";
  children: React.ReactNode;
};

/** Reads `data-reveal-delay` (seconds) from an element. */
const delayOf = (element: Element) =>
  Number((element as HTMLElement).dataset.revealDelay ?? 0) || 0;

/**
 * Scroll-reveal boundary for server-rendered sections. Wrap a section once;
 * mark descendants with `data-reveal`:
 *
 * - `split`   masked rise of `<SplitText>` pieces (headlines, wordmarks)
 * - `fade`    soft lift-and-fade (body copy, CTAs)
 * - `image`   bottom-up wipe; a `data-reveal-inner` child settles from a zoom
 * - `stagger` direct children rise in sequence (cards, list items)
 *
 * Optional `data-reveal-delay="0.15"` offsets one element.
 *
 * Everything is set up inside `gsap.matchMedia()`, so reduced-motion visitors
 * get static content and a mid-session preference change reverts cleanly.
 * `useGSAP` reverts every tween and ScrollTrigger on unmount (route changes),
 * and only transform/opacity/clip-path are animated, so nothing shifts layout.
 * Content is visible by default; the start state is applied only on the
 * client, and below the fold, so there is no flash for visitors without JS.
 */
export function RevealScope({ as: Tag = "div", children, ...props }: RevealScopeProps) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const root = ref.current;
      if (!root) return;
      const mm = gsap.matchMedia();

      mm.add(MEDIA.motionOK, () => {
        // Nested scopes animate their own descendants; skip those here.
        const own = (selector: string) =>
          Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
            (element) => element.closest("[data-reveal-scope]") === root,
          );

        for (const element of own('[data-reveal="split"]')) {
          gsap.fromTo(
            element.querySelectorAll("[data-split]"),
            { yPercent: 110 },
            {
              yPercent: 0,
              duration: 1,
              ease: EASE,
              stagger: 0.055,
              delay: delayOf(element),
              scrollTrigger: { trigger: element, start: REVEAL_START, once: true },
            },
          );
        }

        for (const element of own('[data-reveal="fade"]')) {
          // Opacity only, never `visibility`: hidden links would drop out of
          // the tab order until scrolled to.
          gsap.fromTo(
            element,
            { opacity: 0, y: 24 },
            {
              opacity: 1,
              y: 0,
              duration: 0.9,
              ease: EASE,
              delay: delayOf(element) + 0.1,
              clearProps: "transform",
              scrollTrigger: { trigger: element, start: REVEAL_START, once: true },
            },
          );
        }

        for (const element of own('[data-reveal="image"]')) {
          const inner = element.querySelector("[data-reveal-inner]");
          const tl = gsap.timeline({
            delay: delayOf(element),
            defaults: { duration: 1.25, ease: EASE },
            // The layout box isn't affected by clip-path, so the element
            // itself is a reliable trigger.
            scrollTrigger: { trigger: element, start: REVEAL_START, once: true },
          });
          tl.fromTo(
            element,
            { clipPath: "inset(0% 0% 100% 0%)" },
            { clipPath: "inset(0% 0% 0% 0%)", clearProps: "clipPath" },
          );
          if (inner) {
            tl.fromTo(inner, { scale: 1.14 }, { scale: 1, clearProps: "transform" }, 0);
          }
        }

        for (const group of own('[data-reveal="stagger"]')) {
          const items = Array.from(group.children);
          if (items.length === 0) continue;
          gsap.set(items, { opacity: 0, y: 28 });
          // Batches items that enter together, so long grids reveal row by
          // row instead of waiting on one trigger for the whole list.
          ScrollTrigger.batch(items, {
            start: REVEAL_START,
            once: true,
            onEnter: (batch) =>
              gsap.to(batch, {
                opacity: 1,
                y: 0,
                duration: 0.9,
                ease: EASE,
                stagger: 0.09,
                delay: delayOf(group),
                overwrite: true,
                clearProps: "transform",
              }),
          });
        }
      });
    },
    { scope: ref },
  );

  return (
    <Tag ref={ref} data-reveal-scope="" {...props}>
      {children}
    </Tag>
  );
}
