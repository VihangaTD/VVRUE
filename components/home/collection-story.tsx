import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { ImageReveal } from "@/components/animations/image-reveal";
import { Reveal } from "@/components/animations/reveal";
import { TextReveal } from "@/components/animations/text-reveal";
import { ProductGrid } from "@/components/store/product-grid";
import { Container } from "@/components/shared/container";
import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";
import type { ResolvedSection } from "@/lib/storefront/home";
import { cn } from "@/lib/utils";

type CollectionStoryProps = Extract<ResolvedSection, { kind: "collection" }>;

/** Large storytelling block for one collection: photography, copy, CTA, and its pieces. */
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
    <section aria-labelledby={titleId} className={cn("py-16 sm:py-28", theme === "dark" && "dark")}>
      <Container>
        <div className="grid items-end gap-10 lg:grid-cols-12 lg:gap-14">
          {media ? (
            <ImageReveal className="aspect-[4/3] lg:col-span-7 lg:aspect-[16/11]">
              <MediaImage
                src={media.url}
                alt={media.alt}
                width={media.width}
                height={media.height}
                sizes="(min-width: 1024px) 58vw, 100vw"
                className="size-full object-cover"
              />
            </ImageReveal>
          ) : null}
          <div className="space-y-6 lg:col-span-5 lg:pb-4">
            {subheading ? <p className="eyebrow text-highlight">{subheading}</p> : null}
            <TextReveal
              id={titleId}
              text={heading}
              as="h2"
              className="display text-[clamp(3.25rem,9vw,7.5rem)]"
            />
            {body ? (
              <Reveal>
                <p className="max-w-md font-serif text-xl leading-relaxed text-foreground/85 italic sm:text-2xl">
                  {body}
                </p>
              </Reveal>
            ) : null}
            {cta ? (
              <Button asChild size="lg" variant="outline">
                <Link href={cta.href}>
                  {cta.label}
                  <ArrowRight data-icon="inline-end" aria-hidden="true" />
                </Link>
              </Button>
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
    </section>
  );
}
