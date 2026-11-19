import type { MetadataRoute } from "next";
import { cacheLife, cacheTag } from "next/cache";

import { CACHE_TAGS } from "@/lib/cache-tags";
import { prisma } from "@/lib/db/prisma";
import { publishedProductWhere } from "@/lib/services/catalog";
import { siteConfig } from "@/lib/site-config";

const url = (path: string) => new URL(path, siteConfig.url).toString();

async function getSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheLife("hours");
  cacheTag(CACHE_TAGS.products, CACHE_TAGS.collections, CACHE_TAGS.categories, CACHE_TAGS.content);

  const [products, collections, categories, pages] = await Promise.all([
    prisma.product.findMany({
      where: publishedProductWhere,
      select: { slug: true, updatedAt: true },
    }),
    prisma.collection.findMany({
      where: { isActive: true },
      select: { slug: true, updatedAt: true },
    }),
    prisma.productCategory.findMany({
      where: { isActive: true },
      select: { slug: true, updatedAt: true },
    }),
    prisma.contentPage.findMany({
      where: { status: "PUBLISHED" },
      select: { slug: true, updatedAt: true },
    }),
  ]);

  return [
    { url: url("/"), changeFrequency: "daily", priority: 1 },
    ...["/shop", "/new-arrivals", "/best-sellers", "/sale", "/collections"].map((path) => ({
      url: url(path),
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    ...categories.map((item) => ({
      url: url(`/collections/${item.slug}`),
      lastModified: item.updatedAt,
      priority: 0.8,
    })),
    ...collections.map((item) => ({
      url: url(`/collections/${item.slug}`),
      lastModified: item.updatedAt,
      priority: 0.7,
    })),
    ...products.map((item) => ({
      url: url(`/products/${item.slug}`),
      lastModified: item.updatedAt,
      priority: 0.9,
    })),
    ...pages.map((item) => ({
      url: url(`/pages/${item.slug}`),
      lastModified: item.updatedAt,
      priority: 0.3,
    })),
  ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return getSitemapEntries();
}
