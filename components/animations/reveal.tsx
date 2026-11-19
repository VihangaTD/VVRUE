"use client";

import { m, type HTMLMotionProps } from "motion/react";

import { DURATION, EASE_OUT_EXPO, IN_VIEW } from "@/components/animations/easing";

type RevealProps = HTMLMotionProps<"div"> & {
  /** Seconds to wait before animating, for simple manual staggering. */
  delay?: number;
  /** Vertical travel in px before settling. */
  offset?: number;
};

/**
 * Scroll-triggered fade-and-lift, played once. Under reduced motion the
 * travel is dropped (MotionProvider) and only a short fade remains.
 * Don't wrap LCP content (hero headline/image) in this.
 */
export function Reveal({ children, delay = 0, offset = 16, ...props }: RevealProps) {
  return (
    <m.div
      initial={{ opacity: 0, y: offset }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={IN_VIEW}
      transition={{ duration: DURATION.slow, delay, ease: EASE_OUT_EXPO }}
      {...props}
    >
      {children}
    </m.div>
  );
}
