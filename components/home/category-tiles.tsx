import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { ImageReveal } from "@/components/animations/image-reveal";
import { SectionHeader } from "@/components/home/section-header";
import { Container } from "@/components/shared/container";
import { MediaImage } from "@/components/shared/media-image";
import { pluralize } from "@/lib/format/text";
import type { ResolvedSection } from "@/lib/storefront/home";

type CategoryTilesProps = Extract<ResolvedSection, { kind: "categories" }>;

/** Large editorial category tiles; image wipes in on scroll and slowly zooms on hover. */
export function CategoryTiles({ id, heading, tiles }: CategoryTilesProps) {
  const titleId = `section-${id}`;
  return (
    <section aria-labelledby={titleId} className="pb-16 sm:pb-24">
      <Container>
        <SectionHeader id={titleId} heading={heading} />
        <ul className="grid gap-4 md:grid-cols-2 md:gap-5">
          {tiles.map((tile) => (
            <li key={tile.slug}>
              <Link
                href={`/collections/${tile.slug}`}
                className="dark group/tile relative block overflow-hidden bg-background text-foreground focus-visible:outline-offset-4"
              >
                <ImageReveal className="aspect-[4/5] sm:aspect-[16/13] md:aspect-[4/5]">
                  {tile.image ? (
                    <MediaImage
                      src={tile.image.url}
                      alt={tile.image.alt}
                      width={tile.image.width}
                      height={tile.image.height}
                      sizes="(min-width: 768px) 50vw, 100vw"
                      className="size-full object-cover transition-transform duration-700 ease-out-expo motion-safe:group-hover/tile:scale-[1.04]"
                    />
                  ) : null}
                </ImageReveal>
                <div
                  className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/10 to-transparent"
                  aria-hidden="true"
                />
                <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5 sm:p-8">
                  <div>
                    <p className="eyebrow mb-2 text-foreground/75">
                      {pluralize(tile.productCount, "style")}
                    </p>
                    <h3 className="display text-[clamp(3.25rem,10vw,7rem)] leading-[0.85]">
                      {tile.name}
                    </h3>
                  </div>
                  <span className="grid size-12 shrink-0 place-items-center border border-foreground/60 transition-colors duration-200 group-hover/tile:bg-foreground group-hover/tile:text-background">
                    <ArrowRight
                      aria-hidden="true"
                      className="size-4 transition-transform duration-200 group-hover/tile:translate-x-0.5"
                    />
                    <span className="sr-only">Shop {tile.name}</span>
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
