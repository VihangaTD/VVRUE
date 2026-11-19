import Image from "next/image";

import { BRAND, BRAND_LOGOS, type BrandImage } from "@/lib/brand";
import { cn } from "@/lib/utils";

/*
 * Glyph box of "VVRUE" in Anton at 1000 units (measured): 2295 wide, cap
 * height 859, overshoot 16. The viewBox hugs the letters so the wordmark
 * sizes by height exactly like a logo file; `textLength` with spacing-only
 * adjustment keeps that width even before the web font loads, without ever
 * stretching a glyph.
 */
const WORDMARK = { width: 2295, ascent: 859, descent: 16 } as const;

/**
 * Interim wordmark: the brand name set in the display face, in currentColor.
 * Used only while the official VVRUE artwork isn't installed (lib/brand.ts).
 */
function TypesetWordmark({ title, className }: { title: string; className?: string }) {
  return (
    <svg
      viewBox={`0 ${-WORDMARK.ascent} ${WORDMARK.width} ${WORDMARK.ascent + WORDMARK.descent}`}
      role={title ? "img" : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      className={cn("h-6 w-auto overflow-visible", className)}
      fill="currentColor"
    >
      <text
        x="0"
        y="0"
        fontSize="1000"
        textLength={WORDMARK.width}
        lengthAdjust="spacing"
        style={{ fontFamily: "var(--font-anton), 'Arial Narrow', Impact, sans-serif" }}
      >
        {BRAND.name}
      </text>
    </svg>
  );
}

function LogoFile({
  image,
  title,
  className,
  priority,
}: {
  image: BrandImage;
  title: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={image.src}
      alt={title}
      width={image.width}
      height={image.height}
      priority={priority}
      // Height comes from className; width follows the artwork's own ratio.
      className={cn("h-6 w-auto object-contain", className)}
    />
  );
}

type BrandLogoProps = {
  /** `primary` horizontal logo or the `mark` (compact symbol). */
  variant?: "primary" | "mark";
  /** True on washed-black surfaces: picks the light artwork. */
  onDark?: boolean;
  /** Accessible name; pass "" for a decorative copy. */
  title?: string;
  /** Size by height, e.g. "h-7 lg:h-10"; the width follows the aspect ratio. */
  className?: string;
  priority?: boolean;
};

/**
 * The VVRUE logo. Renders the official file from /public/brand when it's
 * installed (light or dark artwork to suit the surface), otherwise the typeset
 * wordmark. The compact mark falls back to the primary logo until its own
 * artwork exists, so no symbol is ever made up.
 */
export function BrandLogo({
  variant = "primary",
  onDark = false,
  title = BRAND.name,
  className,
  priority,
}: BrandLogoProps) {
  const primary = onDark ? BRAND_LOGOS.primaryOnDark : BRAND_LOGOS.primary;
  const mark = onDark ? BRAND_LOGOS.markOnDark : BRAND_LOGOS.mark;
  const image = variant === "mark" ? (mark ?? primary) : primary;
  if (image) {
    return <LogoFile image={image} title={title} className={className} priority={priority} />;
  }
  return <TypesetWordmark title={title} className={className} />;
}

/**
 * The store's uploaded logo (Settings → Branding) when there is one,
 * otherwise the VVRUE logo. Sized by height through `className`.
 */
export function StoreLogo({
  logo,
  title,
  className,
  onDark,
}: {
  logo: { url: string; width: number; height: number } | null;
  title: string;
  className?: string;
  onDark?: boolean;
}) {
  if (!logo) return <BrandLogo title={title} className={className} onDark={onDark} priority />;
  return (
    <Image
      src={logo.url}
      alt={title}
      width={logo.width}
      height={logo.height}
      priority
      className={cn("h-6 w-auto object-contain", className)}
    />
  );
}
