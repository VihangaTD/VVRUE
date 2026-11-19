import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ProductStatus } from "@/lib/generated/prisma/enums";
import { resolveUnitPrice, type UnitPrice } from "@/lib/pricing";
import type { ProductSort } from "@/lib/catalog/sorts";
import { DomainError } from "@/lib/services/errors";
import {
  activeCampaignWhere,
  activePromotionsInclude,
  toCampaignRules,
} from "@/lib/services/promotions";
import { sizeGuideMeasurementsSchema } from "@/lib/validations/content";

// -----------------------------------------------------------------------------
// Shapes
// -----------------------------------------------------------------------------

const imageSelect = {
  id: true,
  type: true,
  color: true,
  alt: true,
  position: true,
  mediaAsset: { select: { url: true, width: true, height: true, provider: true } },
} satisfies Prisma.ProductImageSelect;

const variantSelect = {
  id: true,
  sku: true,
  size: true,
  color: true,
  colorHex: true,
  price: true,
  compareAtPrice: true,
  stock: true,
  reservedStock: true,
  lowStockThreshold: true,
  position: true,
  isActive: true,
} satisfies Prisma.ProductVariantSelect;

function productCardSelect(now: Date) {
  return {
    id: true,
    name: true,
    slug: true,
    shortDescription: true,
    basePrice: true,
    compareAtPrice: true,
    currency: true,
    fit: true,
    isFeatured: true,
    isNewArrival: true,
    isBestSeller: true,
    publishedAt: true,
    category: { select: { name: true, slug: true } },
    images: { select: imageSelect, orderBy: { position: "asc" }, take: 4 },
    variants: {
      where: { isActive: true },
      select: variantSelect,
      orderBy: { position: "asc" },
    },
    promotions: activePromotionsInclude(now),
  } satisfies Prisma.ProductSelect;
}

type ProductCardRow = Prisma.ProductGetPayload<{ select: ReturnType<typeof productCardSelect> }>;
type VariantRow = ProductCardRow["variants"][number];

export type PricedVariant = Omit<VariantRow, "price" | "compareAtPrice" | "reservedStock"> &
  UnitPrice & {
    available: number;
    isLowStock: boolean;
  };

export type ProductCard = Omit<ProductCardRow, "variants" | "promotions" | "basePrice"> & {
  priceMin: number;
  priceMax: number;
  /** Highest compare-at among variants when on sale, else null. */
  compareAtPrice: number | null;
  isOnSale: boolean;
  isSoldOut: boolean;
  colors: Array<{ name: string; hex: string | null }>;
  sizes: string[];
};

function priceVariants(row: {
  basePrice: number;
  compareAtPrice: number | null;
  variants: VariantRow[];
  promotions: ProductCardRow["promotions"];
}): PricedVariant[] {
  const campaigns = toCampaignRules(row.promotions);
  return row.variants.map(({ price, compareAtPrice, reservedStock, ...variant }) => {
    const available = Math.max(0, variant.stock - reservedStock);
    return {
      ...variant,
      ...resolveUnitPrice({
        basePrice: row.basePrice,
        compareAtPrice: row.compareAtPrice,
        variantPrice: price,
        variantCompareAtPrice: compareAtPrice,
        campaigns,
      }),
      available,
      isLowStock: available > 0 && available <= variant.lowStockThreshold,
    };
  });
}

function toProductCard(row: ProductCardRow): ProductCard {
  const { variants: _variants, promotions: _promotions, basePrice, ...rest } = row;
  const priced = priceVariants(row);
  const prices = priced.map((variant) => variant.price);
  const compareAts = priced
    .map((variant) => variant.compareAtPrice)
    .filter((value): value is number => value !== null);

  const colors = new Map<string, string | null>();
  for (const variant of priced)
    if (!colors.has(variant.color)) colors.set(variant.color, variant.colorHex);

  return {
    ...rest,
    priceMin: prices.length ? Math.min(...prices) : basePrice,
    priceMax: prices.length ? Math.max(...prices) : basePrice,
    compareAtPrice: compareAts.length ? Math.max(...compareAts) : null,
    isOnSale: compareAts.length > 0,
    isSoldOut: priced.every((variant) => variant.available === 0),
    colors: [...colors].map(([name, hex]) => ({ name, hex })),
    sizes: [...new Set(priced.map((variant) => variant.size))],
  };
}

// -----------------------------------------------------------------------------
// Storefront queries
// -----------------------------------------------------------------------------

/** Products visible on the storefront. */
export const publishedProductWhere = {
  status: "PUBLISHED",
  isActive: true,
} satisfies Prisma.ProductWhereInput;

export { PRODUCT_SORTS, isProductSort, type ProductSort } from "@/lib/catalog/sorts";

/**
 * Products with a reduced price: product compare-at above base price
 * (compared in SQL via a field reference), any variant compare-at, or an
 * active campaign. Rare variant-level edge cases are re-checked after pricing.
 */
export function onSaleWhere(db: DbClient, now: Date): Prisma.ProductWhereInput {
  return {
    OR: [
      { compareAtPrice: { gt: db.product.fields.basePrice } },
      { variants: { some: { isActive: true, compareAtPrice: { not: null } } } },
      { promotions: { some: { campaign: activeCampaignWhere(now) } } },
    ],
  };
}

export type ProductListFilters = {
  categorySlug?: string;
  collectionSlug?: string;
  featured?: boolean;
  newArrival?: boolean;
  bestSeller?: boolean;
  tag?: string;
  search?: string;
  /** Only products whose price is reduced (compare-at or an active campaign). */
  onSale?: boolean;
  /** Exclude these product ids (e.g. "more like this" lists). */
  excludeIds?: string[];
  sort?: ProductSort;
  page?: number;
  pageSize?: number;
};

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

const sortOrders: Record<ProductSort, Prisma.ProductOrderByWithRelationInput[]> = {
  featured: [{ isFeatured: "desc" }, { isBestSeller: "desc" }, { publishedAt: "desc" }],
  // Relevance only applies to text search (see lib/storefront/catalog-search.ts).
  relevance: [{ isFeatured: "desc" }, { publishedAt: "desc" }],
  newest: [{ publishedAt: "desc" }, { createdAt: "desc" }],
  "best-selling": [{ unitsSold: "desc" }, { isBestSeller: "desc" }, { publishedAt: "desc" }],
  // Base price ordering; the catalog engine re-sorts by effective price.
  "price-asc": [{ basePrice: "asc" }, { name: "asc" }],
  "price-desc": [{ basePrice: "desc" }, { name: "asc" }],
  alphabetical: [{ name: "asc" }],
};

export async function listPublishedProducts(
  filters: ProductListFilters = {},
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
): Promise<Paginated<ProductCard>> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 24));
  const search = filters.search?.trim();

  const where: Prisma.ProductWhereInput = {
    ...publishedProductWhere,
    ...(filters.categorySlug ? { category: { slug: filters.categorySlug, isActive: true } } : {}),
    ...(filters.collectionSlug
      ? { collections: { some: { collection: { slug: filters.collectionSlug, isActive: true } } } }
      : {}),
    ...(filters.featured ? { isFeatured: true } : {}),
    ...(filters.newArrival ? { isNewArrival: true } : {}),
    ...(filters.bestSeller ? { isBestSeller: true } : {}),
    ...(filters.tag ? { tags: { has: filters.tag } } : {}),
    ...(filters.excludeIds?.length ? { id: { notIn: filters.excludeIds } } : {}),
    AND: [
      ...(search
        ? [
            {
              OR: [
                { name: { contains: search, mode: "insensitive" as const } },
                { shortDescription: { contains: search, mode: "insensitive" as const } },
                { tags: { has: search.toLowerCase() } },
              ],
            },
          ]
        : []),
      ...(filters.onSale ? [onSaleWhere(db, now)] : []),
    ],
  };

  const [total, rows] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      select: productCardSelect(now),
      orderBy: sortOrders[filters.sort ?? "featured"],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const items = rows.map(toProductCard);
  return {
    items: filters.onSale ? items.filter((item) => item.isOnSale) : items,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** Published product cards for the given ids, in the same order. */
export async function getProductCardsByIds(
  ids: readonly string[],
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
): Promise<ProductCard[]> {
  if (ids.length === 0) return [];
  const rows = await db.product.findMany({
    where: { ...publishedProductWhere, id: { in: [...ids] } },
    select: productCardSelect(now),
  });
  const byId = new Map(rows.map((row) => [row.id, toProductCard(row)]));
  return ids.map((id) => byId.get(id)).filter((card): card is ProductCard => card !== undefined);
}

export type WishlistItem = ProductCard & {
  /** Purchasable variants with live price and availability (for "Move to bag"). */
  variants: Array<{
    id: string;
    size: string;
    color: string;
    price: number;
    available: number;
  }>;
};

/**
 * Wishlist ids saved on a device → current product data. Ids of products
 * that were deleted, archived, or unpublished come back in `missing`, so the
 * device can drop them instead of showing broken cards.
 */
export async function getWishlistItems(
  ids: readonly string[],
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
): Promise<{ items: WishlistItem[]; missing: string[] }> {
  if (ids.length === 0) return { items: [], missing: [] };
  const rows = await db.product.findMany({
    where: { ...publishedProductWhere, id: { in: [...ids] } },
    select: productCardSelect(now),
  });
  const byId = new Map(
    rows.map((row) => [
      row.id,
      {
        ...toProductCard(row),
        variants: priceVariants(row).map((variant) => ({
          id: variant.id,
          size: variant.size,
          color: variant.color,
          price: variant.price,
          available: variant.available,
        })),
      } satisfies WishlistItem,
    ]),
  );
  return {
    items: ids.map((id) => byId.get(id)).filter((item): item is WishlistItem => item !== undefined),
    missing: ids.filter((id) => !byId.has(id)),
  };
}

export async function getPublishedProductBySlug(
  slug: string,
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
) {
  return loadProductDetail({ ...publishedProductWhere, slug }, { now, db });
}

/** Admin preview: the same detail for any status (drafts included). */
export async function getProductDetailForPreview(
  id: string,
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
) {
  return loadProductDetail({ id }, { now, db });
}

async function loadProductDetail(
  where: Prisma.ProductWhereInput,
  { now, db }: { now: Date; db: DbClient },
) {
  const row = await db.product.findFirst({
    where,
    select: {
      ...productCardSelect(now),
      status: true,
      description: true,
      material: true,
      fabricWeightGsm: true,
      careInstructions: true,
      washFinish: true,
      tags: true,
      seoTitle: true,
      seoDescription: true,
      images: { select: imageSelect, orderBy: { position: "asc" } },
      sizeGuide: {
        select: { name: true, unit: true, description: true, fitNotes: true, measurements: true },
      },
      collections: {
        where: { collection: { isActive: true } },
        select: { collection: { select: { name: true, slug: true } } },
      },
    },
  });
  if (!row) return null;

  const card = toProductCard(row);
  const { sizeGuide, collections, ...detail } = row;
  return {
    ...detail,
    ...card,
    variants: priceVariants(row),
    collections: collections.map((entry) => entry.collection),
    sizeGuide: sizeGuide
      ? { ...sizeGuide, measurements: sizeGuideMeasurementsSchema.parse(sizeGuide.measurements) }
      : null,
  };
}

export type ProductDetail = NonNullable<Awaited<ReturnType<typeof getPublishedProductBySlug>>>;

export async function listCategories({
  activeOnly = true,
  db = prisma,
}: { activeOnly?: boolean; db?: DbClient } = {}) {
  return db.productCategory.findMany({
    where: activeOnly ? { isActive: true } : undefined,
    orderBy: [{ position: "asc" }, { name: "asc" }],
    include: { _count: { select: { products: { where: publishedProductWhere } } } },
  });
}

export async function getCategoryBySlug(slug: string, db: DbClient = prisma) {
  return db.productCategory.findFirst({ where: { slug, isActive: true } });
}

export async function listCollections({
  featuredOnly = false,
  db = prisma,
}: { featuredOnly?: boolean; db?: DbClient } = {}) {
  return db.collection.findMany({
    where: { isActive: true, ...(featuredOnly ? { isFeatured: true } : {}) },
    orderBy: [{ position: "asc" }, { name: "asc" }],
    include: {
      heroImage: { select: { url: true, alt: true, width: true, height: true } },
      _count: { select: { products: { where: { product: publishedProductWhere } } } },
    },
  });
}

export async function getCollectionBySlug(slug: string, db: DbClient = prisma) {
  return db.collection.findFirst({
    where: { slug, isActive: true },
    include: { heroImage: { select: { url: true, alt: true, width: true, height: true } } },
  });
}

// -----------------------------------------------------------------------------
// Admin queries and lifecycle
// -----------------------------------------------------------------------------

export async function listProductsForAdmin(
  {
    status,
    search,
    page = 1,
    pageSize = 25,
  }: { status?: ProductStatus; search?: string; page?: number; pageSize?: number } = {},
  db: DbClient = prisma,
) {
  const where: Prisma.ProductWhereInput = {
    ...(status ? { status } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { slug: { contains: search, mode: "insensitive" } },
            { variants: { some: { sku: { contains: search, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };
  const [total, items] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        category: { select: { name: true } },
        images: { take: 1, orderBy: { position: "asc" }, select: imageSelect },
        variants: { select: { stock: true, reservedStock: true } },
      },
    }),
  ]);
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getProductForAdmin(id: string, db: DbClient = prisma) {
  return db.product.findUnique({
    where: { id },
    include: {
      category: true,
      sizeGuide: true,
      images: { orderBy: { position: "asc" }, include: { mediaAsset: true } },
      variants: { orderBy: { position: "asc" } },
      collections: { include: { collection: true } },
      promotions: { include: { campaign: true } },
    },
  });
}

/**
 * Moves a product through draft → published → archived. Products are never
 * hard-deleted once they have history; archiving hides them everywhere while
 * order lines keep their snapshots.
 */
export async function setProductStatus(id: string, status: ProductStatus, db: DbClient = prisma) {
  const product = await db.product.findUnique({
    where: { id },
    select: { status: true, publishedAt: true },
  });
  if (!product) throw new DomainError("NOT_FOUND", "Product not found");

  const now = new Date();
  return db.product.update({
    where: { id },
    data: {
      status,
      publishedAt: status === "PUBLISHED" ? (product.publishedAt ?? now) : product.publishedAt,
      archivedAt: status === "ARCHIVED" ? now : null,
    },
  });
}

// -----------------------------------------------------------------------------
// Live variant state (product page)
// -----------------------------------------------------------------------------

export type LiveVariant =
  | {
      status: "available" | "sold_out";
      variantId: string;
      sku: string;
      size: string;
      color: string;
      price: number;
      compareAtPrice: number | null;
      available: number;
      isLowStock: boolean;
    }
  | { status: "unavailable" };

/**
 * Resolves a colour + size selection to the actual variant, straight from
 * the database (uncached): SKU, effective price including active campaigns,
 * and purchasable stock. Archived/unpublished products and inactive variants
 * resolve to `unavailable`.
 */
export async function getLiveVariant(
  input: { productId: string; color: string; size: string },
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
): Promise<LiveVariant> {
  const variant = await db.productVariant.findFirst({
    where: { productId: input.productId, color: input.color, size: input.size },
    select: {
      id: true,
      sku: true,
      size: true,
      color: true,
      price: true,
      compareAtPrice: true,
      stock: true,
      reservedStock: true,
      lowStockThreshold: true,
      isActive: true,
      product: {
        select: {
          status: true,
          isActive: true,
          basePrice: true,
          compareAtPrice: true,
          promotions: activePromotionsInclude(now),
        },
      },
    },
  });
  if (
    !variant ||
    !variant.isActive ||
    variant.product.status !== "PUBLISHED" ||
    !variant.product.isActive
  ) {
    return { status: "unavailable" };
  }
  const unit = resolveUnitPrice({
    basePrice: variant.product.basePrice,
    compareAtPrice: variant.product.compareAtPrice,
    variantPrice: variant.price,
    variantCompareAtPrice: variant.compareAtPrice,
    campaigns: toCampaignRules(variant.product.promotions),
  });
  const available = Math.max(0, variant.stock - variant.reservedStock);
  return {
    status: available > 0 ? "available" : "sold_out",
    variantId: variant.id,
    sku: variant.sku,
    size: variant.size,
    color: variant.color,
    price: unit.price,
    compareAtPrice: unit.compareAtPrice,
    available,
    isLowStock: available > 0 && available <= variant.lowStockThreshold,
  };
}
