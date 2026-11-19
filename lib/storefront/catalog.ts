import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { CACHE_TAGS, productTag } from "@/lib/cache-tags";
import { prisma } from "@/lib/db/prisma";
import {
  getCollectionBySlug,
  getProductCardsByIds,
  getPublishedProductBySlug,
  listCollections,
  listPublishedProducts,
  publishedProductWhere,
} from "@/lib/services/catalog";
import { getPublishedPage } from "@/lib/services/content";
import { getReviewSummary, listApprovedReviews } from "@/lib/services/reviews";
import { getSetting } from "@/lib/services/settings";

/** Cached, tag-invalidated storefront reads used by catalog routes. */

export type CollectionPage = {
  kind: "collection" | "category";
  slug: string;
  name: string;
  description: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  image: { url: string; alt: string | null; width: number | null; height: number | null } | null;
};

/**
 * /collections/[slug] serves curated collections *and* categories
 * (e.g. /collections/t-shirts). A collection wins if both share a slug.
 */
export async function getCollectionPage(slug: string): Promise<CollectionPage | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(CACHE_TAGS.collections, CACHE_TAGS.categories);

  const collection = await getCollectionBySlug(slug);
  if (collection) {
    return {
      kind: "collection",
      slug: collection.slug,
      name: collection.name,
      description: collection.description,
      seoTitle: collection.seoTitle,
      seoDescription: collection.seoDescription,
      image: collection.heroImage,
    };
  }
  const category = await prisma.productCategory.findFirst({
    where: { slug, isActive: true },
    include: { image: { select: { url: true, alt: true, width: true, height: true } } },
  });
  if (!category) return null;
  return {
    kind: "category",
    slug: category.slug,
    name: category.name,
    description: category.description,
    seoTitle: category.seoTitle,
    seoDescription: category.seoDescription,
    image: category.image,
  };
}

export async function getCollectionPageSlugs() {
  "use cache";
  cacheLife("hours");
  cacheTag(CACHE_TAGS.collections, CACHE_TAGS.categories);
  const [collections, categories] = await Promise.all([
    prisma.collection.findMany({ where: { isActive: true }, select: { slug: true } }),
    prisma.productCategory.findMany({ where: { isActive: true }, select: { slug: true } }),
  ]);
  return [...new Set([...collections, ...categories].map((row) => row.slug))];
}

export async function getCollectionsIndex() {
  "use cache";
  cacheLife("hours");
  cacheTag(CACHE_TAGS.collections, CACHE_TAGS.categories);
  const [collections, categories] = await Promise.all([
    listCollections(),
    prisma.productCategory.findMany({
      where: { isActive: true },
      orderBy: [{ position: "asc" }, { name: "asc" }],
      include: {
        image: { select: { url: true, alt: true, width: true, height: true } },
        _count: { select: { products: { where: publishedProductWhere } } },
      },
    }),
  ]);
  return { collections, categories };
}

export async function getProductPageData(slug: string) {
  "use cache";
  cacheLife("minutes");
  cacheTag(
    CACHE_TAGS.products,
    CACHE_TAGS.reviews,
    CACHE_TAGS.settings,
    CACHE_TAGS.content,
    productTag(slug),
  );
  const product = await getPublishedProductBySlug(slug);
  if (!product) return null;
  const [summary, reviews, related, shipping, checkout, returnsPage, reviewSettings] =
    await Promise.all([
      getReviewSummary(product.id),
      listApprovedReviews(product.id, { pageSize: 6 }),
      listPublishedProducts({
        categorySlug: product.category.slug,
        excludeIds: [product.id],
        sort: "featured",
        pageSize: 4,
      }),
      getSetting("shipping"),
      getSetting("checkout"),
      getPublishedPage("returns"),
      getSetting("reviews"),
    ]);
  return {
    product,
    summary,
    reviews: reviews.items,
    reviewTotal: reviews.total,
    related: related.items,
    shipping,
    maxQuantityPerLine: checkout.maxQuantityPerLine,
    /** Settings → Reviews: hide ratings and reviews on product pages. */
    showReviews: reviewSettings.showOnProductPages,
    returns: returnsPage
      ? { excerpt: returnsPage.excerpt, href: `/pages/${returnsPage.slug}` }
      : null,
  };
}

export async function getProductSlugs() {
  "use cache";
  cacheLife("hours");
  cacheTag(CACHE_TAGS.products);
  const rows = await prisma.product.findMany({
    where: publishedProductWhere,
    select: { slug: true },
  });
  return rows.map((row) => row.slug);
}

export async function getContentPageSlugs() {
  "use cache";
  cacheLife("hours");
  cacheTag(CACHE_TAGS.content);
  const rows = await prisma.contentPage.findMany({
    where: { status: "PUBLISHED" },
    select: { slug: true },
  });
  return rows.map((row) => row.slug);
}

/** generateStaticParams must return at least one entry with Cache Components. */
export function atLeastOne<T extends Record<string, string>>(params: T[], placeholder: T): T[] {
  return params.length > 0 ? params : [placeholder];
}

/** Cached product cards for a fixed list of ids (prices include active campaigns). */
export async function getProductCards(ids: readonly string[]) {
  "use cache";
  cacheLife("minutes");
  cacheTag(CACHE_TAGS.products);
  return getProductCardsByIds([...ids]);
}
