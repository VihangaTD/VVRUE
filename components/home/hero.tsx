import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { HeroIntro } from "@/components/animations/gsap/hero-intro";
import { SplitText } from "@/components/animations/gsap/split-text";
import { ArtDirectedImage } from "@/components/shared/art-directed-image";
import { BackgroundVideo } from "@/components/shared/background-video";
import { Button } from "@/components/ui/button";
import type { ResolvedSection } from "@/lib/storefront/home";
import { cn } from "@/lib/utils";

type HeroProps = Extract<ResolvedSection, { kind: "hero" }>;

/** Without JavaScript the GSAP start state (globals.css) must not hide the copy. */
const NO_SCRIPT_CSS =
  "[data-hero] [data-split],[data-hero]{opacity:1!important;transform:none!important}";

/**
 * Full-bleed editorial hero. The media is the LCP element: it is preloaded,
 * art-directed (portrait crop on phones), and only *settles* from a slight
 * zoom (transform-only) so it paints immediately. The copy enters on one GSAP
 * timeline (`HeroIntro`). Video is supported for future Cloudinary uploads
 * and pauses for reduced motion.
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
    <HeroIntro
      aria-labelledby="hero-title"
      className="dark relative isolate flex [height:calc(100svh-5.75rem)] min-h-[34rem] overflow-hidden bg-background text-foreground lg:[height:calc(100svh-9.5rem)] lg:max-h-[58rem] lg:min-h-[40rem]"
    >
      <noscript>
        <style>{NO_SCRIPT_CSS}</style>
      </noscript>
      <div className="absolute inset-0 -z-10" data-hero-parallax>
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
        {/* Grounds the copy on bright photos without darkening the whole frame. */}
        <div
          className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-ink/70 to-transparent"
          aria-hidden="true"
        />
      </div>

      <div
        data-hero="content"
        className={cn(
          "mx-auto flex w-full max-w-[90rem] flex-col justify-end gap-5 px-4 pb-10 sm:gap-6 sm:px-6 sm:pb-14 lg:px-10 lg:pb-20",
          align === "center" && "items-center text-center",
        )}
      >
        {eyebrow ? (
          <p data-hero="eyebrow" className="eyebrow flex items-center gap-3 text-foreground/85">
            <span aria-hidden="true" className="h-px w-8 bg-highlight" />
            {eyebrow}
          </p>
        ) : null}
        <h1
          id="hero-title"
          data-hero="title"
          // Phones get a poster-scale headline that fills the width; from
          // `sm` it scales with the viewport up to the desktop cap.
          className="display max-w-[12ch] text-[clamp(4rem,22vw,8rem)] tracking-tightest sm:text-[clamp(4rem,16vw,13rem)]"
        >
          <SplitText text={heading} />
        </h1>
        {subheading ? (
          <p
            data-hero="sub"
            className="max-w-md font-serif text-[1.625rem] leading-[1.2] text-foreground/90 italic sm:text-3xl"
          >
            {subheading}
          </p>
        ) : null}
        {primary || secondary ? (
          <div data-hero="cta" className="flex flex-col gap-3 pt-2 xs:flex-row">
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
        data-hero="cue"
        className="pointer-events-none absolute right-10 bottom-20 hidden flex-col items-center gap-3 text-foreground/70 lg:flex"
      >
        <span className="eyebrow [writing-mode:vertical-rl]">Scroll</span>
        <span className="h-14 w-px origin-top bg-current motion-safe:animate-[scroll-cue_2.4s_cubic-bezier(0.16,1,0.3,1)_1.2s_infinite]" />
      </div>
    </HeroIntro>
  );
}
