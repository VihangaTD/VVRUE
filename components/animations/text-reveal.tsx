"use client";

import { m, type Variants } from "motion/react";

import { DURATION, EASE_OUT_EXPO, IN_VIEW } from "@/components/animations/easing";
import { cn } from "@/lib/utils";

const tags = { h1: m.h1, h2: m.h2, h3: m.h3, p: m.p, span: m.span } as const;

type TextRevealProps = {
  text: string;
  id?: string;
  as?: keyof typeof tags;
  className?: string;
  /** Seconds between words. */
  stagger?: number;
  delay?: number;
  /** `mount` plays immediately; `inView` waits for the element to scroll in. */
  trigger?: "mount" | "inView";
};

const word: Variants = {
  hidden: { y: "105%" },
  visible: { y: "0%", transition: { duration: DURATION.slow, ease: EASE_OUT_EXPO } },
};

/**
 * Word-by-word masked reveal for headings. Screen readers get the plain
 * sentence; the animated words are presentational. Under reduced motion the
 * words appear in place immediately.
 */
export function TextReveal({
  text,
  id,
  as = "h2",
  className,
  stagger = 0.045,
  delay = 0,
  trigger = "inView",
}: TextRevealProps) {
  const Tag = tags[as];
  const words = text.split(/\s+/).filter(Boolean);
  const play =
    trigger === "mount" ? { animate: "visible" } : { whileInView: "visible", viewport: IN_VIEW };

  return (
    <Tag
      id={id}
      className={cn(className)}
      initial="hidden"
      {...play}
      variants={{ visible: { transition: { staggerChildren: stagger, delayChildren: delay } } }}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((value, index) => (
          <span
            key={`${value}-${index}`}
            className="inline-block overflow-hidden pb-[0.08em] align-bottom"
          >
            <m.span className="inline-block will-change-transform" variants={word}>
              {value}
            </m.span>
            {index < words.length - 1 ? " " : null}
          </span>
        ))}
      </span>
    </Tag>
  );
}
