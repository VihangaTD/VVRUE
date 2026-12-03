/**
 * Single entry point for GSAP. Import `gsap`, `ScrollTrigger` and `useGSAP`
 * from here (client components only), never from "gsap" directly, so the
 * plugins are registered exactly once and the defaults below apply.
 *
 * Division of labour:
 * - GSAP: editorial timelines (hero, section reveals, menu, footer, marquee).
 * - Motion (`m.*`): drawers, overlays and other mount/unmount UI transitions.
 * - CSS: hovers, presses and tiny state feedback.
 * One element is never animated by more than one of these.
 */
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, useGSAP);
  // Selectors that match nothing (an optional eyebrow, say) are expected.
  gsap.config({ nullTargetWarn: false });
  // Mobile browser chrome showing/hiding resizes the viewport constantly;
  // recalculating every trigger on that is wasted work and causes jumps.
  ScrollTrigger.config({ ignoreMobileResize: true });
}

export { gsap, ScrollTrigger, useGSAP };

/** `gsap.matchMedia()` conditions shared by every GSAP animation. */
export const MEDIA = {
  /** Animations only run when the visitor hasn't asked for reduced motion. */
  motionOK: "(prefers-reduced-motion: no-preference)",
  /** Pointer-and-hover desktops: the only place scroll-linked depth runs. */
  desktop: "(min-width: 1024px) and (hover: hover)",
} as const;

/** GSAP twin of `--ease-out-expo` / `EASE_OUT_EXPO`. */
export const EASE = "expo.out";

/** Reveal triggers fire when the element's top passes 88% of the viewport. */
export const REVEAL_START = "top 88%";
