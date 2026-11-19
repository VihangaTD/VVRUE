"use client";

import { m, type HTMLMotionProps, type Variants } from "motion/react";

import { DURATION, EASE_OUT_EXPO, IN_VIEW } from "@/components/animations/easing";

const item: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: { opacity: 1, y: 0, transition: { duration: DURATION.base, ease: EASE_OUT_EXPO } },
};

type StaggerGroupProps = Omit<HTMLMotionProps<"ul">, "variants"> & {
  /** Seconds between children (keep small so long grids don't feel slow). */
  stagger?: number;
};

/** Scroll-triggered list whose `<StaggerItem>` children fade up in sequence. */
export function StaggerGroup({ children, stagger = 0.05, ...props }: StaggerGroupProps) {
  return (
    <m.ul
      initial="hidden"
      whileInView="visible"
      viewport={IN_VIEW}
      variants={{ visible: { transition: { staggerChildren: stagger } } }}
      {...props}
    >
      {children}
    </m.ul>
  );
}

export function StaggerItem({ children, ...props }: Omit<HTMLMotionProps<"li">, "variants">) {
  return (
    <m.li variants={item} {...props}>
      {children}
    </m.li>
  );
}
