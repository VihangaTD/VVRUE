import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { TextReveal } from "@/components/animations/text-reveal";
import { ArtDirectedImage } from "@/components/shared/art-directed-image";
import { BackgroundVideo } from "@/components/shared/background-video";
import { Button } from "@/components/ui/button";
import type { ResolvedSection } from "@/lib/storefront/home";
import { cn } from "@/lib/utils";

type HeroProps = Extract<ResolvedSection, { kind: "hero" }>;

/**
 * Full-bleed editorial hero. The media is the LCP element: it is preloaded,
 * art-directed (portrait crop on phones), and only *settles* from a slight
 * zoom (transform-only) so it paints immediately. Video is supported for
 * future Cloudinary uploads and pauses for reduced motion.
 */
export function Hero({
  heading,
  subheading,
  eyebrow,
  primary,
  secondary,
  media,
  mobileMedia,
  align,
  overlay,
}: HeroProps) {
  return (
    <section
      aria-labelledby="hero-title"
      className="dark relative isolate flex [height:calc(100svh-5.75rem)] min-h-[34rem] overflow-hidden bg-background text-foreground lg:[height:calc(100svh-9.5rem)] lg:max-h-[58rem] lg:min-h-[40rem]"
    >
      <div className="absolute inset-0 -z-10">
        {media?.type === "VIDEO" ? (
          <BackgroundVideo src={media.url} label={media.alt} />
        ) : media ? (
          <div className="size-full motion-safe:animate-hero-settle">
            <ArtDirectedImage
              desktop={media}
              mobile={mobileMedia}
              alt={media.alt}
              priority
              sizes="100vw"
            />
          </div>
        ) : null}
        <div
          className="absolute inset-0 bg-gradient-to-t from-ink via-ink/40 to-transparent lg:bg-gradient-to-r lg:via-ink/30"
          style={{ opacity: Math.min(1, 0.55 + overlay / 100) }}
          aria-hidden="true"
        />
      </div>

      <div
        className={cn(
          "mx-auto flex w-full max-w-[90rem] flex-col justify-end gap-6 px-4 pb-10 sm:px-6 sm:pb-14 lg:px-10 lg:pb-20",
          align === "center" && "items-center text-center",
        )}
      >
        {eyebrow ? (
          <p className="eyebrow text-foreground/80 motion-safe:animate-page-enter">{eyebrow}</p>
        ) : null}
        <TextReveal
          id="hero-title"
          text={heading}
          as="h1"
          trigger="mount"
          stagger={0.08}
          // Phones get a poster-scale headline that fills the width; from
          // `sm` it scales with the viewport up to the desktop cap.
          className="display max-w-[12ch] text-[clamp(4.25rem,23vw,8rem)] tracking-tightest sm:text-[clamp(4rem,17vw,13.5rem)]"
        />
        {subheading ? (
          <p className="max-w-md font-serif text-2xl leading-snug italic motion-safe:animate-rise motion-safe:[animation-delay:320ms] sm:text-3xl">
            {subheading}
          </p>
        ) : null}
        {primary || secondary ? (
          <div className="flex flex-col gap-3 pt-2 motion-safe:animate-rise motion-safe:[animation-delay:440ms] xs:flex-row">
            {primary ? (
              <Button asChild size="lg" className="w-full xs:w-auto">
                <Link href={primary.href}>
                  {primary.label}
                  <ArrowRight data-icon="inline-end" aria-hidden="true" />
                </Link>
              </Button>
            ) : null}
            {secondary ? (
              <Button asChild size="lg" variant="outline" className="w-full xs:w-auto">
                <Link href={secondary.href}>{secondary.label}</Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Desktop scroll cue: decorative, the page scrolls normally. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-10 bottom-20 hidden flex-col items-center gap-3 text-foreground/70 motion-safe:animate-rise motion-safe:[animation-delay:700ms] lg:flex"
      >
        <span className="eyebrow [writing-mode:vertical-rl]">Scroll</span>
        <span className="h-14 w-px origin-top bg-current motion-safe:animate-[scroll-cue_2.4s_cubic-bezier(0.16,1,0.3,1)_1.2s_infinite]" />
      </div>
    </section>
  );
}
