import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { BRAND } from "@/lib/brand";
import { ImageReveal } from "@/components/animations/image-reveal";
import { Container } from "@/components/shared/container";
import { EmptyState } from "@/components/shared/empty-state";
import { MediaImage } from "@/components/shared/media-image";
import { pluralize } from "@/lib/format/text";
import { getCollectionsIndex } from "@/lib/storefront/catalog";

export const metadata: Metadata = {
  title: "Collections",
  description: `Shop ${BRAND.name} by category, drop, and series.`,
  alternates: { canonical: "/collections" },
};

type Tile = {
  slug: string;
  name: string;
  count: number;
  image: { url: string; width: number | null; height: number | null } | null;
};

function TileGrid({
  tiles,
  unit,
  featureFirst = false,
}: {
  tiles: Tile[];
  unit: string;
  featureFirst?: boolean;
}) {
  return (
    <ul className="grid gap-5 md:grid-cols-2">
      {tiles.map((tile, index) => {
        const featured = featureFirst && index === 0;
        return (
          <li key={tile.slug} className={featured ? "md:col-span-2" : undefined}>
            <Link
              href={`/collections/${tile.slug}`}
              className="dark group/tile relative block overflow-hidden bg-background text-foreground"
            >
              <ImageReveal className={featured ? "aspect-[4/3] md:aspect-[21/9]" : "aspect-[4/3]"}>
                {tile.image ? (
                  <MediaImage
                    src={tile.image.url}
                    alt=""
                    width={tile.image.width ?? 1600}
                    height={tile.image.height ?? 900}
                    sizes={featured ? "100vw" : "(min-width: 768px) 50vw, 100vw"}
                    className="size-full object-cover object-[center_30%] opacity-90 transition-transform duration-700 motion-safe:group-hover/tile:scale-[1.03]"
                  />
                ) : null}
              </ImageReveal>
              <div
                className="absolute inset-0 bg-gradient-to-t from-ink/85 to-transparent"
                aria-hidden="true"
              />
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-5 sm:p-8">
                <div>
                  <p className="eyebrow mb-2 text-foreground/75">{pluralize(tile.count, unit)}</p>
                  <h3 className="display text-[clamp(2.5rem,7vw,5.5rem)] leading-[0.9]">
                    {tile.name}
                  </h3>
                </div>
                <ArrowRight
                  aria-hidden="true"
                  className="mb-2 size-5 shrink-0 transition-transform group-hover/tile:translate-x-1"
                />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default async function CollectionsPage() {
  const { collections, categories } = await getCollectionsIndex();

  return (
    <>
      <header className="border-b border-border">
        <Container className="py-12 sm:py-16">
          <p className="eyebrow mb-3 text-muted-foreground">Categories, drops & series</p>
          <h1 className="display text-[clamp(3.5rem,12vw,9rem)] tracking-tightest">Collections</h1>
        </Container>
      </header>
      <Container className="space-y-16 py-10 sm:py-14">
        {categories.length === 0 && collections.length === 0 ? (
          <EmptyState
            tone="editorial"
            title="Nothing here yet"
            description="Collections will appear here once they're published."
          />
        ) : null}
        {categories.length > 0 ? (
          <section aria-labelledby="categories-title" className="space-y-6">
            <h2 id="categories-title" className="display text-4xl sm:text-5xl">
              By category
            </h2>
            <TileGrid
              unit="style"
              tiles={categories.map((category) => ({
                slug: category.slug,
                name: category.name,
                count: category._count.products,
                image: category.image,
              }))}
            />
          </section>
        ) : null}
        {collections.length > 0 ? (
          <section aria-labelledby="series-title" className="space-y-6">
            <h2 id="series-title" className="display text-4xl sm:text-5xl">
              Drops & series
            </h2>
            <TileGrid
              unit="piece"
              featureFirst
              tiles={collections.map((collection) => ({
                slug: collection.slug,
                name: collection.name,
                count: collection._count.products,
                image: collection.heroImage,
              }))}
            />
          </section>
        ) : null}
      </Container>
    </>
  );
}
