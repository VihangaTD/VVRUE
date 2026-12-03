"use client";

import { useRef } from "react";

import { EASE, MEDIA, gsap, useGSAP } from "@/components/animations/gsap/core";

type HeroIntroProps = React.HTMLAttributes<HTMLElement> & { children: React.ReactNode };

/**
 * Above-the-fold entrance for the homepage hero, as one GSAP timeline:
 * headline words rise out of their masks, then the eyebrow, subline, CTAs and
 * scroll cue follow. On hover-capable desktops the media drifts slower than
 * the page as the hero scrolls away (scrubbed, transform-only, no hijacking).
 *
 * The start state for `[data-hero]` pieces comes from CSS (globals.css,
 * motion-OK only) so the server HTML doesn't flash before hydration; a
 * `<noscript>` rule in the root layout undoes it without JavaScript. The
 * media is never hidden, so Largest Contentful Paint isn't delayed.
 */
export function HeroIntro({ children, ...props }: HeroIntroProps) {
  const ref = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const root = ref.current;
      if (!root) return;
      const q = gsap.utils.selector(root);
      const mm = gsap.matchMedia();

      mm.add(MEDIA.motionOK, () => {
        const tl = gsap.timeline({ defaults: { ease: EASE } });
        // `y: 0` on both ends matters: GSAP parses the CSS start state
        // (translate3d(0, 110%, 0)) into a cached pixel `y`, which would
        // otherwise survive the tween and leave the words below their masks.
        tl.fromTo(
          q('[data-hero="title"] [data-split]'),
          { yPercent: 110, y: 0 },
          { yPercent: 0, y: 0, duration: 1.2, stagger: 0.085 },
          0.05,
        )
          .fromTo(
            q('[data-hero="eyebrow"]'),
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: 0.8 },
            0.15,
          )
          .fromTo(
            q('[data-hero="sub"]'),
            { opacity: 0, y: 18 },
            { opacity: 1, y: 0, duration: 0.9 },
            0.45,
          )
          .fromTo(
            q('[data-hero="cta"]'),
            { opacity: 0, y: 18 },
            { opacity: 1, y: 0, duration: 0.9 },
            0.58,
          )
          .fromTo(q('[data-hero="cue"]'), { opacity: 0 }, { opacity: 1, duration: 1 }, 0.95);
      });

      mm.add(`${MEDIA.motionOK} and ${MEDIA.desktop}`, () => {
        // Moving the media down while the hero scrolls up keeps its top edge
        // above the viewport, so no gap ever shows.
        gsap.to(q("[data-hero-parallax]"), {
          yPercent: 14,
          ease: "none",
          scrollTrigger: { trigger: root, start: "top top", end: "bottom top", scrub: true },
        });
        gsap.to(q('[data-hero="content"]'), {
          yPercent: -12,
          opacity: 0.2,
          ease: "none",
          scrollTrigger: { trigger: root, start: "top top", end: "bottom top", scrub: true },
        });
      });
    },
    { scope: ref },
  );

  return (
    <section ref={ref} {...props}>
      {children}
    </section>
  );
}
