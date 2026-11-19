import { Suspense } from "react";

import { CatalogResults, type CatalogResultsProps } from "@/components/catalog/catalog-results";
import { CatalogSkeleton } from "@/components/catalog/product-grid-skeleton";
import { Container } from "@/components/shared/container";
import { MediaImage } from "@/components/shared/media-image";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Results({
  searchParams,
  ...props
}: Omit<CatalogResultsProps, "searchParams"> & { searchParams: SearchParams }) {
  return <CatalogResults {...props} searchParams={await searchParams} />;
}

/**
 * Catalog page: a static editorial header (prerendered shell) plus URL-driven
 * results streamed inside Suspense with a matching skeleton.
 */
export function CatalogPage({
  title,
  eyebrow,
  description,
  image,
  searchParams,
  ...results
}: Omit<CatalogResultsProps, "searchParams" | "label"> & {
  title: string;
  eyebrow?: string;
  description?: string | null;
  image?: { url: string; alt: string | null; width: number | null; height: number | null } | null;
  searchParams: SearchParams;
}) {
  return (
    <>
      <header
        className={image ? "dark relative isolate overflow-hidden" : "border-b border-border"}
      >
        {image ? (
          <div className="absolute inset-0 -z-10">
            {/* Settles from a slight zoom like the homepage hero (transform only). */}
            <div className="absolute inset-0 motion-safe:animate-hero-settle">
              <MediaImage
                src={image.url}
                alt=""
                fill
                priority
                sizes="100vw"
                className="object-cover object-[center_25%] opacity-70"
              />
            </div>
            <div className="absolute inset-0 bg-gradient-to-t from-ink/90 via-ink/40 to-ink/10" />
          </div>
        ) : null}
        <Container
          className={
            image
              ? "flex min-h-[20rem] flex-col justify-end py-12 sm:min-h-[26rem]"
              : "py-12 sm:py-16"
          }
        >
          {eyebrow ? (
            <p className="eyebrow mb-3 text-muted-foreground motion-safe:animate-rise">{eyebrow}</p>
          ) : null}
          <h1 className="display text-[clamp(3.5rem,12vw,9rem)] tracking-tightest motion-safe:animate-rise motion-safe:[animation-delay:60ms]">
            {title}
          </h1>
          {description ? (
            <p className="mt-4 max-w-xl text-sm text-muted-foreground motion-safe:animate-rise motion-safe:[animation-delay:140ms] sm:text-base">
              {description}
            </p>
          ) : null}
        </Container>
      </header>
      <Container className="py-8 sm:py-12">
        <Suspense fallback={<CatalogSkeleton />}>
          <Results {...results} label={title} searchParams={searchParams} />
        </Suspense>
      </Container>
    </>
  );
}
