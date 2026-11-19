import { BRAND } from "@/lib/brand";
import { Marquee } from "@/components/animations/marquee";
import type { ResolvedSection } from "@/lib/storefront/home";

type BrandMarqueeProps = Extract<ResolvedSection, { kind: "marquee" }>;

/** Oversized brand ticker. Two rows run in opposite directions; CSS only. */
export function BrandMarquee({ items, speedSeconds, rows }: BrandMarqueeProps) {
  const row = (reverse: boolean) => (
    <Marquee
      items={items}
      duration={speedSeconds}
      reverse={reverse}
      separator={<span className="text-highlight">—</span>}
      className="display py-3 text-[clamp(3rem,9vw,7.5rem)] leading-none"
      trackClassName="gap-6 pr-6 sm:gap-10 sm:pr-10"
    />
  );
  return (
    <section
      aria-label={`${BRAND.name} brand values`}
      className="overflow-hidden border-y border-border py-4 sm:py-6"
    >
      {row(false)}
      {rows === 2 ? (
        <div
          className="text-transparent [-webkit-text-stroke:1.5px_var(--color-foreground)]"
          aria-hidden="true"
        >
          {row(true)}
        </div>
      ) : null}
    </section>
  );
}
