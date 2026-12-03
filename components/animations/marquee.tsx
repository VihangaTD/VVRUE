import { MarqueeTrack } from "@/components/animations/gsap/marquee-track";
import { cn } from "@/lib/utils";

type MarqueeProps = {
  items: readonly React.ReactNode[];
  /** Seconds for one full loop. */
  duration?: number;
  className?: string;
  /** Applied to each item group (gap, separators). */
  trackClassName?: string;
  separator?: React.ReactNode;
  /** Accessible name for the region. */
  label?: string;
  /** Scroll right-to-left (default) or left-to-right. */
  reverse?: boolean;
};

/**
 * Infinite ticker. Server-rendered with a CSS loop; `MarqueeTrack` hands it
 * to GSAP after hydration (scroll-velocity boost, eased hover stop, paused
 * off screen). The duplicated track is hidden from assistive tech, the loop
 * pauses on hover/focus, and it stops entirely when reduced motion is requested.
 */
export function Marquee({
  items,
  duration = 40,
  className,
  trackClassName,
  separator = "✶",
  label,
  reverse = false,
}: MarqueeProps) {
  const track = (hidden: boolean) => (
    <ul
      aria-hidden={hidden || undefined}
      className={cn("flex shrink-0 items-center gap-8 pr-8", trackClassName)}
    >
      {items.map((item, index) => (
        <li key={index} className="flex items-center gap-8 whitespace-nowrap">
          {/* Links in the duplicate track must not be reachable by keyboard. */}
          <span inert={hidden || undefined}>{item}</span>
          {separator ? (
            <span aria-hidden="true" className="text-highlight">
              {separator}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <div
      role={label ? "region" : undefined}
      aria-label={label}
      className={cn(
        // Soft edges: type eases in and out of view instead of being cut off.
        "group relative flex overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]",
        className,
      )}
      style={{ "--marquee-duration": `${duration}s` } as React.CSSProperties}
    >
      <MarqueeTrack
        duration={duration}
        reverse={reverse}
        className="group-focus-within:[animation-play-state:paused] group-hover:[animation-play-state:paused]"
      >
        {track(false)}
        {track(true)}
      </MarqueeTrack>
    </div>
  );
}
