"use client";

import { useRef } from "react";

import { MEDIA, ScrollTrigger, gsap, useGSAP } from "@/components/animations/gsap/core";
import { cn } from "@/lib/utils";

type MarqueeTrackProps = {
  children: React.ReactNode;
  /** Seconds for one full loop at rest. */
  duration: number;
  reverse?: boolean;
  className?: string;
};

/**
 * Moving strip of a `<Marquee>`. Server HTML runs the CSS loop (`animate-
 * marquee`); after hydration GSAP takes over from the exact same position
 * and adds what CSS can't:
 * - scrolling briefly speeds the loop up with scroll velocity, then it eases
 *   back to its resting pace (never reverses or scrubs, so it stays calm);
 * - hover/focus glides it to a stop instead of freezing mid-frame;
 * - it pauses entirely while off screen.
 * Reduced motion: no loop at all (the CSS fallback is disabled there too).
 */
export function MarqueeTrack({
  children,
  duration,
  reverse = false,
  className,
}: MarqueeTrackProps) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const track = ref.current;
      const region = track?.parentElement;
      if (!track || !region) return;
      const mm = gsap.matchMedia();

      mm.add(MEDIA.motionOK, () => {
        // Continue from wherever the CSS loop has got to.
        const css = track.getAnimations?.()[0];
        const elapsed = typeof css?.currentTime === "number" ? css.currentTime / 1000 : 0;
        track.dataset.gsap = "";

        const loop = gsap.fromTo(
          track,
          { xPercent: reverse ? -50 : 0 },
          { xPercent: reverse ? 0 : -50, duration, ease: "none", repeat: -1 },
        );
        loop.progress((elapsed % duration) / duration);

        let held = false;
        const settle = (timeScale: number, seconds: number) =>
          gsap.to(loop, { timeScale, duration: seconds, ease: "power2.out", overwrite: true });

        const visibility = ScrollTrigger.create({
          trigger: region,
          start: "top bottom",
          end: "bottom top",
          onToggle: (self) => loop.paused(!self.isActive),
          onUpdate: (self) => {
            if (held) return;
            const boost = gsap.utils.clamp(1, 3.5, 1 + Math.abs(self.getVelocity()) / 700);
            if (boost > loop.timeScale()) {
              gsap.to(loop, {
                timeScale: boost,
                duration: 0.25,
                ease: "power2.out",
                overwrite: true,
                onComplete: () => void settle(1, 1.4),
              });
            }
          },
        });
        if (!visibility.isActive) loop.pause();

        const hold = () => {
          held = true;
          settle(0, 0.6);
        };
        const release = () => {
          held = false;
          settle(1, 0.8);
        };
        // Mouse only: a tap fires pointerenter with no matching leave, which
        // would leave the strip stopped on touch screens.
        const onPointerEnter = (event: PointerEvent) => {
          if (event.pointerType === "mouse") hold();
        };
        const onPointerLeave = (event: PointerEvent) => {
          if (event.pointerType === "mouse") release();
        };
        const onFocusOut = (event: FocusEvent) => {
          if (!region.contains(event.relatedTarget as Node | null)) release();
        };
        region.addEventListener("pointerenter", onPointerEnter);
        region.addEventListener("pointerleave", onPointerLeave);
        region.addEventListener("focusin", hold);
        region.addEventListener("focusout", onFocusOut);

        return () => {
          region.removeEventListener("pointerenter", onPointerEnter);
          region.removeEventListener("pointerleave", onPointerLeave);
          region.removeEventListener("focusin", hold);
          region.removeEventListener("focusout", onFocusOut);
          delete track.dataset.gsap;
        };
      });
    },
    { scope: ref, dependencies: [duration, reverse] },
  );

  return (
    <div
      ref={ref}
      data-marquee-track=""
      className={cn(
        "flex w-max animate-marquee will-change-transform motion-reduce:animate-none",
        reverse && "[animation-direction:reverse]",
        className,
      )}
    >
      {children}
    </div>
  );
}
