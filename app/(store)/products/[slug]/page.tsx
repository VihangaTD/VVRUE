import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProductDetails } from "@/components/product/product-details";
import { ProductReviews } from "@/components/product/product-reviews";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { JsonLd } from "@/components/seo/json-ld";
import { PDP_END_ID } from "@/components/product/constants";
import { ProductView } from "@/components/product/product-view";
import { RecentlyViewed, RecordRecentlyViewed } from "@/components/product/recently-viewed";
import { Container } from "@/components/shared/container";
import { StarRating } from "@/components/shared/star-rating";
import { ProductGrid } from "@/components/store/product-grid";
import { productImageAlt } from "@/lib/format/alt";
import { slugifyValue } from "@/lib/catalog/query";
import { toClientVariant } from "@/lib/catalog/variants";
import { pluralize } from "@/lib/format/text";
import { siteConfig } from "@/lib/site-config";
import { atLeastOne, getProductPageData, getProductSlugs } from "@/lib/storefront/catalog";

// Unknown and archived slugs get a real HTTP 404 from proxy.ts before this
// page renders; notFound() below remains as a safety net (soft 404 with noindex).
export async function generateStaticParams() {
  return atLeastOne(
    (await getProductSlugs()).map((slug) => ({ slug })),
    { slug: "__none__" },
  );
}

export async function generateMetadata({
  params,
}: PageProps<"/products/[slug]">): Promise<Metadata> {
  const data = await getProductPageData((await params).slug);
  if (!data) return {};
  const { product } = data;
  const image = product.images[0];
  const inStock = product.variants.some((variant) => variant.available > 0);
  const lowestPrice = Math.min(...product.variants.map((variant) => variant.price));
  return {
    title: product.seoTitle ?? product.name,
    description: product.seoDescription ?? product.shortDescription,
    alternates: { canonical: `/products/${product.slug}` },
    // Product availability and price for link previews and shopping crawlers.
    other: {
      "product:availability": inStock ? "in stock" : "out of stock",
      ...(Number.isFinite(lowestPrice)
        ? {
            "product:price:amount": (lowestPrice / 100).toFixed(2),
            "product:price:currency": product.currency,
          }
        : {}),
    },
    openGraph: image
      ? {
          type: "website",
          images: [
            {
              url: image.mediaAsset.url,
              alt: productImageAlt(image, product.name),
              width: image.mediaAsset.width ?? undefined,
              height: image.mediaAsset.height ?? undefined,
            },
          ],
        }
      : undefined,
  };
}

export default async function ProductPage({ params }: PageProps<"/products/[slug]">) {
  const data = await getProductPageData((await params).slug);
  if (!data) notFound();
  const {
    product,
    summary,
    reviews,
    reviewTotal,
    related,
    shipping,
    returns,
    maxQuantityPerLine,
    showReviews,
  } = data;

  const variants = product.variants.map((variant) => toClientVariant(variant, maxQuantityPerLine));
  const images = product.images.map((image) => ({
    id: image.id,
    url: image.mediaAsset.url,
    alt: productImageAlt(image, product.name),
    width: image.mediaAsset.width ?? 1600,
    height: image.mediaAsset.height ?? 2000,
    type: image.type,
    color: image.color,
  }));
  const productUrl = new URL(`/products/${product.slug}`, siteConfig.url).toString();

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.shortDescription,
    url: productUrl,
    category: product.category.name,
    productGroupID: product.slug,
    image: product.images.map((image) => new URL(image.mediaAsset.url, siteConfig.url).toString()),
    sku: product.variants[0]?.sku,
    brand: { "@type": "Brand", name: siteConfig.name },
    material: product.material ?? undefined,
    ...(showReviews && summary.count > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: summary.average,
            reviewCount: summary.count,
          },
        }
      : {}),
    offers: product.variants.map((variant) => ({
      "@type": "Offer",
      sku: variant.sku,
      name: `${variant.color} / ${variant.size}`,
      priceCurrency: product.currency,
      price: (variant.price / 100).toFixed(2),
      availability:
        variant.available > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: siteConfig.name },
      url: `${productUrl}?color=${encodeURIComponent(slugifyValue(variant.color))}&size=${encodeURIComponent(variant.size)}`,
    })),
  };

  return (
    <>
      <JsonLd data={jsonLd} />
      <RecordRecentlyViewed productId={product.id} />
      <Container className="py-4 sm:py-8">
        <Breadcrumbs
          className="mb-4 sm:mb-6"
          items={[
            { name: "Shop", href: "/shop" },
            { name: product.category.name, href: `/collections/${product.category.slug}` },
            { name: product.name, href: `/products/${product.slug}` },
          ]}
        />

        <ProductView
          productId={product.id}
          productName={product.name}
          currency={product.currency}
          variants={variants}
          images={images}
          maxQuantityPerLine={maxQuantityPerLine}
          sizeGuide={product.sizeGuide}
          header={
            <>
              <div className="flex flex-wrap gap-3">
                {product.isNewArrival ? <p className="eyebrow text-highlight">New drop</p> : null}
                {product.isBestSeller ? (
                  <p className="eyebrow text-muted-foreground">Best seller</p>
                ) : null}
              </div>
              <h1 className="display text-[clamp(2.5rem,6vw,4.5rem)]">{product.name}</h1>
              {!showReviews ? null : summary.count > 0 && summary.average !== null ? (
                <a
                  href="#reviews"
                  className="inline-flex min-h-6 items-center gap-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <StarRating rating={summary.average} className="text-highlight" />
                  {summary.average.toFixed(1)} · {pluralize(summary.count, "review")}
                </a>
              ) : (
                <p className="text-xs text-muted-foreground">No reviews yet</p>
              )}
            </>
          }
          intro={
            <p className="text-sm leading-relaxed text-muted-foreground">
              {product.shortDescription}
            </p>
          }
        >
          <ProductDetails
            product={product}
            sizeGuide={product.sizeGuide}
            shipping={shipping}
            returns={returns}
          />
        </ProductView>
      </Container>

      {showReviews ? (
        <ProductReviews
          productId={product.id}
          summary={summary}
          reviews={reviews}
          total={reviewTotal}
        />
      ) : null}

      {related.length > 0 ? (
        <section aria-labelledby="related-title" className="border-t border-border py-16">
          <Container>
            <h2 id="related-title" className="display mb-8 text-5xl sm:text-6xl">
              You might also like
            </h2>
            <ProductGrid products={related} layout="rail" label="Related products" />
          </Container>
        </section>
      ) : null}

      <RecentlyViewed excludeId={product.id} />
      <div id={PDP_END_ID} aria-hidden="true" className="h-px" />
    </>
  );
}
