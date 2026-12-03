import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { RevealScope } from "@/components/animations/gsap/reveal-scope";
import { SplitText } from "@/components/animations/gsap/split-text";
import { ProductGrid } from "@/components/store/product-grid";
import { Container } from "@/components/shared/container";
import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";
import type { ResolvedSection } from "@/lib/storefront/home";
import { cn } from "@/lib/utils";

type CollectionStoryProps = Extract<ResolvedSection, { kind: "collection" }>;

/**
 * Large storytelling block for one collection: photography, copy, CTA, and
 * its pieces. GSAP reveals the image and copy; the product rail keeps its
 * own (Motion) card stagger.
 */
export function CollectionStory({
  id,
  heading,
  subheading,
  body,
  cta,
  media,
  theme,
  products,
}: CollectionStoryProps) {
  const titleId = `section-${id}`;
  return (
    <RevealScope
      as="section"
      aria-labelledby={titleId}
      className={cn("py-16 sm:py-28", theme === "dark" && "dark")}
    >
      <Container>
        <div className="grid items-end gap-10 lg:grid-cols-12 lg:gap-14">
          {media ? (
            <div
              data-reveal="image"
              className="relative aspect-[4/3] overflow-hidden lg:col-span-7 lg:aspect-[16/11]"
            >
              <div data-reveal-inner className="size-full">
                <MediaImage
                  src={media.url}
                  alt={media.alt}
                  width={media.width}
                  height={media.height}
                  sizes="(min-width: 1024px) 58vw, 100vw"
                  className="size-full object-cover"
                />
              </div>
            </div>
          ) : null}
          <div className="space-y-6 lg:col-span-5 lg:pb-4">
            {subheading ? (
              <p data-reveal="fade" className="eyebrow text-highlight">
                {subheading}
              </p>
            ) : null}
            <h2
              id={titleId}
              data-reveal="split"
              className="display text-[clamp(3.25rem,9vw,7.5rem)]"
            >
              <SplitText text={heading} />
            </h2>
            {body ? (
              <p
                data-reveal="fade"
                data-reveal-delay="0.2"
                className="max-w-md font-serif text-xl leading-snug text-foreground/85 italic sm:text-2xl"
              >
                {body}
              </p>
            ) : null}
            {cta ? (
              <div data-reveal="fade" data-reveal-delay="0.3">
                <Button asChild size="lg" variant="outline">
                  <Link href={cta.href}>
                    {cta.label}
                    <ArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            ) : null}
          </div>
        </div>
        {products.length > 0 ? (
          <div className="mt-16 border-t border-border pt-10 sm:mt-20">
            <p className="eyebrow mb-8 text-muted-foreground">From the collection</p>
            <ProductGrid products={products} layout="rail" label={`${heading} products`} />
          </div>
        ) : null}
      </Container>
    </RevealScope>
  );
}
