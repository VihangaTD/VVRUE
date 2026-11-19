"use client";

import { m, useReducedMotion, type Variants } from "motion/react";

import { EASE_OUT_EXPO, IN_VIEW } from "@/components/animations/easing";
import { cn } from "@/lib/utils";

type ImageRevealProps = {
  children: React.ReactNode;
  className?: string;
  delay?: number;
};

/**
 * Wipes an image in from the bottom with a slight settle-in zoom when it
 * scrolls into view. Use below the fold only (never on the LCP image).
 * Reduced motion: the image is shown immediately with no wipe or zoom.
 *
 * The *unclipped* outer wrapper is what's observed: an element clipped to
 * zero area by `clip-path` never reports an intersection, so observing the
 * clipped layer itself would leave the image hidden forever.
 */
export function ImageReveal({ children, className, delay = 0 }: ImageRevealProps) {
  const reduced = useReducedMotion();
  // Same initial markup on server and client; only the transition differs.
  const variants: Variants = {
    hidden: { clipPath: "inset(0 0 100% 0)", scale: 1.06 },
    visible: {
      clipPath: "inset(0 0 0% 0)",
      scale: 1,
      transition: { duration: reduced ? 0 : 0.45, delay: reduced ? 0 : delay, ease: EASE_OUT_EXPO },
    },
  };

  return (
    <m.div
      className={cn("relative overflow-hidden", className)}
      initial="hidden"
      whileInView="visible"
      viewport={IN_VIEW}
    >
      <m.div className="size-full" variants={variants}>
        {children}
      </m.div>
    </m.div>
  );
}
