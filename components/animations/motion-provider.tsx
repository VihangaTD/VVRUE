"use client";

import { LazyMotion, MotionConfig, domAnimation } from "motion/react";

import { EASE_OUT_EXPO } from "@/components/animations/easing";

/**
 * App-wide Motion settings.
 * - LazyMotion + `domAnimation` ships only the animation/gesture/in-view
 *   features (no layout or drag), keeping the client bundle small. `strict`
 *   enforces using the lightweight `m.*` components everywhere.
 * - `reducedMotion="user"` honours the OS setting: transforms are skipped and
 *   only opacity fades remain.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user" transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}
