import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { CACHE_TAGS } from "@/lib/cache-tags";
import { runCatalogQuery, type CatalogFacets, type CatalogRow } from "@/lib/catalog/engine";
import {
  slugifyValue,
  visibleIds,
  type CatalogQuery,
  type CatalogScope,
} from "@/lib/catalog/query";
import { prisma } from "@/lib/db/prisma";
import { getCurrencyExponent } from "@/lib/format/currency";
import type { Prisma } from "@/lib/generated/prisma/client";
import { resolveUnitPrice } from "@/lib/pricing";
import {
  getProductCardsByIds,
  onSaleWhere,
  publishedProductWhere,
  type ProductCard,
} from "@/lib/services/catalog";
import { activePromotionsInclude, toCampaignRules } from "@/lib/services/promotions";
import { siteConfig } from "@/lib/site-config";

const NEW_ARRIVAL_DAYS = 60;
const MAX_SEARCH_MATCHES = 500;

// -----------------------------------------------------------------------------
// Full-text search
// -----------------------------------------------------------------------------

/** "washed hood" → "washed:* & hood:*". Tokens are letters/digits only. */
export function toPrefixTsQuery(input: string): string | null {
  const tokens = input
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.slice(0, 8);
  return tokens?.length ? tokens.map((token) => `${token}:*`).join(" & ") : null;
}

/**
 * Ranked product ids for a query. Uses the weighted `search_vector` (name >
 * tags > short description > description) with prefix matching, plus a
 * fallback on colour, category, and collection names, which live outside
 * the product row.
 */
async function searchProductIds(q: string): Promise<Map<string, number>> {
  const ranks = new Map<string, number>();
  const tsQuery = toPrefixTsQuery(q);
  if (tsQuery) {
    const rows = await prisma.$queryRaw<Array<{ id: string; rank: number }>>`
      SELECT p."id", ts_rank_cd(p."search_vector", query)::float8 AS rank
      FROM "Product" p, to_tsquery('english', ${tsQuery}) query
      WHERE p."search_vector" @@ query AND p."status" = 'PUBLISHED' AND p."isActive" = true
      ORDER BY rank DESC
      LIMIT ${MAX_SEARCH_MATCHES}`;
    for (const row of rows) ranks.set(row.id, row.rank + 1);
  }

  const term = q.trim();
  if (term.length >= 2) {
    const related = await prisma.product.findMany({
      where: {
        ...publishedProductWhere,
        OR: [
          {
            variants: { some: { isActive: true, color: { contains: term, mode: "insensitive" } } },
          },
          { category: { name: { contains: term, mode: "insensitive" } } },
          {
            collections: {
              some: { collection: { name: { contains: term, mode: "insensitive" } } },
            },
          },
        ],
      },
      select: { id: true },
      take: MAX_SEARCH_MATCHES,
    });
    for (const row of related) if (!ranks.has(row.id)) ranks.set(row.id, 0.5);
  }
  return ranks;
}

// -----------------------------------------------------------------------------
// Scope loading
// -----------------------------------------------------------------------------

async function scopeWhere(scope: CatalogScope, now: Date) {
  const base: Prisma.ProductWhereInput = { ...publishedProductWhere };
  switch (scope.kind) {
    case "all":
      return { where: base };
    case "category":
      return { where: { ...base, category: { slug: scope.slug, isActive: true } } };
    case "collection":
      return {
        where: {
          ...base,
          collections: { some: { collection: { slug: scope.slug, isActive: true } } },
        },
      };
    case "new":
      return {
        where: {
          ...base,
          OR: [
            { isNewArrival: true },
            { publishedAt: { gte: new Date(now.getTime() - NEW_ARRIVAL_DAYS * 86_400_000) } },
          ],
        },
      };
    case "best":
      return { where: { ...base, OR: [{ unitsSold: { gt: 0 } }, { isBestSeller: true }] } };
    case "sale":
      return { where: { ...base, ...onSaleWhere(prisma, now) } };
    case "search": {
      const ranks = await searchProductIds(scope.q);
      return { where: { ...base, id: { in: [...ranks.keys()] } }, ranks };
    }
  }
}

/**
 * Lightweight, priced rows for every product in a scope, straight from
 * PostgreSQL. Use `loadCatalogRows` (cached) in the app; this uncached
 * version exists for tests and scripts.
 */
export async function fetchCatalogRows(
  scope: CatalogScope,
  now = new Date(),
): Promise<{ rows: CatalogRow[]; currency: string }> {
  const { where, ranks } = await scopeWhere(scope, now);
  const products = await prisma.product.findMany({
    where,
    select: {
      id: true,
      name: true,
      publishedAt: true,
      isFeatured: true,
      isBestSeller: true,
      isNewArrival: true,
      unitsSold: true,
      fit: true,
      material: true,
      basePrice: true,
      compareAtPrice: true,
      currency: true,
      category: { select: { slug: true, name: true } },
      collections: {
        where: { collection: { isActive: true } },
        select: { collection: { select: { slug: true, name: true } } },
      },
      variants: {
        where: { isActive: true },
        orderBy: { position: "asc" },
        select: {
          size: true,
          color: true,
          colorHex: true,
          price: true,
          compareAtPrice: true,
          stock: true,
          reservedStock: true,
        },
      },
      promotions: activePromotionsInclude(now),
    },
  });

  const rows: CatalogRow[] = products.map((product) => {
    const campaigns = toCampaignRules(product.promotions);
    const variants = product.variants.map((variant) => {
      const unit = resolveUnitPrice({
        basePrice: product.basePrice,
        compareAtPrice: product.compareAtPrice,
        variantPrice: variant.price,
        variantCompareAtPrice: variant.compareAtPrice,
        campaigns,
      });
      return {
        size: variant.size,
        color: variant.color,
        colorSlug: slugifyValue(variant.color),
        colorHex: variant.colorHex,
        available: Math.max(0, variant.stock - variant.reservedStock),
        price: unit.price,
        compareAtPrice: unit.compareAtPrice,
      };
    });
    return {
      id: product.id,
      name: product.name,
      publishedAt: product.publishedAt?.getTime() ?? 0,
      isFeatured: product.isFeatured,
      isBestSeller: product.isBestSeller,
      isNewArrival: product.isNewArrival,
      unitsSold: product.unitsSold,
      fit: product.fit,
      material: product.material,
      materialSlug: product.material ? slugifyValue(product.material) : null,
      category: product.category,
      collections: product.collections.map((entry) => entry.collection),
      variants,
      isOnSale: variants.some((variant) => variant.compareAtPrice !== null),
      rank: ranks?.get(product.id) ?? 0,
    };
  });

  return {
    rows: scope.kind === "sale" ? rows.filter((row) => row.isOnSale) : rows,
    currency: products[0]?.currency ?? siteConfig.currency,
  };
}

/** Cached per scope; invalidated by the products/collections/categories tags. */
export async function loadCatalogRows(
  scope: CatalogScope,
): Promise<{ rows: CatalogRow[]; currency: string }> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CACHE_TAGS.products, CACHE_TAGS.collections, CACHE_TAGS.categories);
  return fetchCatalogRows(scope);
}

// -----------------------------------------------------------------------------
// Query
// -----------------------------------------------------------------------------

export type CatalogResult = {
  items: ProductCard[];
  total: number;
  shown: number;
  hasMore: boolean;
  facets: CatalogFacets;
  currency: string;
};

/** Filtered, sorted, faceted results for one scope + URL query. */
export async function queryCatalog(
  scope: CatalogScope,
  query: CatalogQuery,
): Promise<CatalogResult> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CACHE_TAGS.products, CACHE_TAGS.collections, CACHE_TAGS.categories);

  const { rows, currency } = await loadCatalogRows(scope);
  const minorUnit = 10 ** getCurrencyExponent(currency);
  const { ids, facets } = runCatalogQuery(rows, query, minorUnit);
  const { visible, hasMore } = visibleIds(ids, query.page);
  const items = await getProductCardsByIds(visible);
  return {
    items,
    total: ids.length,
    shown: items.length,
    hasMore,
    facets,
    currency,
  };
}

/** Result count only (live "Show N products" in the filter sheet). */
export async function countCatalog(scope: CatalogScope, query: CatalogQuery): Promise<number> {
  const { rows, currency } = await loadCatalogRows(scope);
  return runCatalogQuery(rows, query, 10 ** getCurrencyExponent(currency)).ids.length;
}

// -----------------------------------------------------------------------------
// Suggestions (search overlay)
// -----------------------------------------------------------------------------

export type SearchSuggestions = {
  query: string;
  terms: string[];
  products: Array<{
    id: string;
    name: string;
    slug: string;
    imageUrl: string | null;
    imageAlt: string;
    price: number;
    compareAtPrice: number | null;
    currency: string;
  }>;
  links: Array<{ label: string; href: string; kind: "category" | "collection" }>;
};

export async function getSearchSuggestions(rawQuery: string): Promise<SearchSuggestions> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CACHE_TAGS.products, CACHE_TAGS.collections, CACHE_TAGS.categories);
  return fetchSearchSuggestions(rawQuery);
}

/** Uncached suggestions (see getSearchSuggestions). */
export async function fetchSearchSuggestions(rawQuery: string): Promise<SearchSuggestions> {
  const query = rawQuery.trim().toLowerCase();
  const toProducts = (cards: ProductCard[]) =>
    cards.map((card) => {
      const image = card.images.find((candidate) => candidate.type === "FRONT") ?? card.images[0];
      return {
        id: card.id,
        name: card.name,
        slug: card.slug,
        imageUrl: image?.mediaAsset.url ?? null,
        imageAlt: image?.alt ?? card.name,
        price: card.priceMin,
        compareAtPrice: card.compareAtPrice,
        currency: card.currency,
      };
    });

  if (!query) {
    // Empty query: popular terms (most-used tags) and best-selling products.
    const [tags, best] = await Promise.all([
      prisma.$queryRaw<Array<{ tag: string }>>`
        SELECT t AS tag FROM "Product", unnest("tags") t
        WHERE "status" = 'PUBLISHED' AND "isActive" = true AND t <> 'demo'
        GROUP BY t ORDER BY COUNT(*) DESC, t ASC LIMIT 6`,
      prisma.product.findMany({
        where: publishedProductWhere,
        orderBy: [{ unitsSold: "desc" }, { isBestSeller: "desc" }],
        select: { id: true },
        take: 4,
      }),
    ]);
    return {
      query,
      terms: tags.map((row) => row.tag),
      products: toProducts(await getProductCardsByIds(best.map((row) => row.id))),
      links: [],
    };
  }

  const pattern = `${query.replace(/[%_\\]/g, "")}%`;
  const contains = query.replace(/[%_\\]/g, "");
  const [ranks, tags, categories, collections] = await Promise.all([
    searchProductIds(query),
    prisma.$queryRaw<Array<{ tag: string }>>`
      SELECT DISTINCT t AS tag FROM "Product", unnest("tags") t
      WHERE "status" = 'PUBLISHED' AND "isActive" = true AND t <> 'demo' AND t ILIKE ${pattern}
      ORDER BY t ASC LIMIT 5`,
    prisma.productCategory.findMany({
      where: { isActive: true, name: { contains, mode: "insensitive" } },
      select: { name: true, slug: true },
      take: 3,
    }),
    prisma.collection.findMany({
      where: { isActive: true, name: { contains, mode: "insensitive" } },
      select: { name: true, slug: true },
      take: 3,
    }),
  ]);
  const topIds = [...ranks.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id]) => id);

  return {
    query,
    terms: tags.map((row) => row.tag).filter((tag) => tag !== query),
    products: toProducts(await getProductCardsByIds(topIds)),
    links: [
      ...categories.map((category) => ({
        label: category.name,
        href: `/collections/${category.slug}`,
        kind: "category" as const,
      })),
      ...collections.map((collection) => ({
        label: collection.name,
        href: `/collections/${collection.slug}`,
        kind: "collection" as const,
      })),
    ],
  };
}
