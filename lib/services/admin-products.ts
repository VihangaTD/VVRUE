import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient, TransactionClient } from "@/lib/db/types";
import { Prisma } from "@/lib/generated/prisma/client";
import type { ProductStatus } from "@/lib/generated/prisma/enums";
import { DomainError, isUniqueConstraintError } from "@/lib/services/errors";
import { adjustStock } from "@/lib/services/inventory";
import { syncProductCampaigns } from "@/lib/services/admin-promotions";
import { mediaListSelect, replaceProductImages, toMediaItem } from "@/lib/services/media";
import { getSetting } from "@/lib/services/settings";
import { productInputSchema, type ProductData } from "@/lib/validations/product";

/**
 * Admin product management. Products are never hard-deleted once they have
 * history: archiving takes them off sale, variants with history are
 * deactivated, and order lines keep their own snapshots.
 */

/** Each product's scheduled sale is a dedicated, high-priority campaign. */
export const productSaleSlug = (productId: string) => `product-sale-${productId}`;
const PRODUCT_SALE_PRIORITY = 1000;

function majorUnits(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return "";
  return (minor / 100).toFixed(2);
}

/** Everything the editor needs, converted to form values. */
export async function getProductForEditor(id: string, db: DbClient = prisma) {
  const product = await db.product.findUnique({
    where: { id },
    include: {
      variants: { orderBy: [{ isActive: "desc" }, { position: "asc" }] },
      images: {
        orderBy: { position: "asc" },
        include: { mediaAsset: { select: mediaListSelect } },
      },
      collections: { select: { collectionId: true } },
      _count: { select: { orderItems: true } },
    },
  });
  if (!product) return null;
  const sale = await db.promotionCampaign.findUnique({ where: { slug: productSaleSlug(id) } });

  return {
    id: product.id,
    slug: product.slug,
    status: product.status,
    publishedAt: product.publishedAt?.toISOString() ?? null,
    archivedAt: product.archivedAt?.toISOString() ?? null,
    orderCount: product._count.orderItems,
    variantStock: Object.fromEntries(
      product.variants.map((variant) => [
        variant.id,
        { reserved: variant.reservedStock, stock: variant.stock },
      ]),
    ),
    imageMedia: Object.fromEntries(
      product.images.map((image) => [image.mediaAssetId, toMediaItem(image.mediaAsset)]),
    ),
    values: {
      name: product.name,
      slug: product.slug,
      shortDescription: product.shortDescription,
      description: product.description,
      categoryId: product.categoryId,
      collectionIds: product.collections.map((entry) => entry.collectionId),
      tags: product.tags,
      basePrice: majorUnits(product.basePrice),
      compareAtPrice: majorUnits(product.compareAtPrice),
      sale: sale
        ? {
            price: majorUnits(product.basePrice - sale.value),
            startsAt: sale.startsAt.toISOString(),
            endsAt: sale.endsAt?.toISOString() ?? "",
          }
        : null,
      fit: product.fit,
      material: product.material ?? "",
      fabricWeightGsm: product.fabricWeightGsm,
      careInstructions: product.careInstructions ?? "",
      washFinish: product.washFinish ?? "",
      sizeGuideId: product.sizeGuideId,
      seoTitle: product.seoTitle ?? "",
      seoDescription: product.seoDescription ?? "",
      isFeatured: product.isFeatured,
      isNewArrival: product.isNewArrival,
      isBestSeller: product.isBestSeller,
      status: product.status,
      variants: product.variants.map((variant) => ({
        id: variant.id,
        color: variant.color,
        colorHex: variant.colorHex,
        size: variant.size,
        sku: variant.sku,
        price: majorUnits(variant.price),
        compareAtPrice: majorUnits(variant.compareAtPrice),
        stock: variant.stock,
        lowStockThreshold: variant.lowStockThreshold,
        isActive: variant.isActive,
      })),
      images: product.images.map((image) => ({
        mediaAssetId: image.mediaAssetId,
        type: image.type,
        color: image.color,
        alt: image.alt,
      })),
    },
  };
}

export type ProductEditorData = NonNullable<Awaited<ReturnType<typeof getProductForEditor>>>;

/** Choices for the editor's selects. */
export async function getProductEditorOptions(db: DbClient = prisma) {
  const [categories, collections, sizeGuides, shipping, inventory] = await Promise.all([
    db.productCategory.findMany({
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { id: true, name: true, isActive: true },
    }),
    db.collection.findMany({
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { id: true, name: true, isActive: true },
    }),
    db.sizeGuide.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getSetting("shipping", db),
    getSetting("inventory", db),
  ]);
  return {
    categories,
    collections,
    sizeGuides,
    currency: shipping.currency,
    defaultLowStockThreshold: inventory.defaultLowStockThreshold,
  };
}

async function assertUniqueFields(
  tx: TransactionClient,
  productId: string | null,
  data: ProductData,
) {
  const slugOwner = await tx.product.findUnique({
    where: { slug: data.slug },
    select: { id: true },
  });
  if (slugOwner && slugOwner.id !== productId) {
    throw new DomainError("VALIDATION", "Another product already uses this slug", {
      field: "slug",
    });
  }
  const skus = data.variants.map((variant) => variant.sku);
  const taken = await tx.productVariant.findMany({
    where: { sku: { in: skus }, ...(productId ? { productId: { not: productId } } : {}) },
    select: { sku: true },
  });
  if (taken.length > 0) {
    const index = data.variants.findIndex((variant) => variant.sku === taken[0]?.sku);
    throw new DomainError("VALIDATION", `SKU ${taken[0]?.sku} belongs to another product`, {
      field: `variants.${index}.sku`,
    });
  }
}

async function syncSale(
  tx: TransactionClient,
  product: { id: string; name: string; basePrice: number },
  sale: ProductData["sale"],
) {
  const slug = productSaleSlug(product.id);
  if (!sale) {
    await tx.promotionCampaign.deleteMany({ where: { slug } });
    return;
  }
  const data = {
    name: `Product sale: ${product.name}`.slice(0, 120),
    description: "Managed from the product editor.",
    type: "FIXED_AMOUNT" as const,
    value: product.basePrice - sale.price,
    priority: PRODUCT_SALE_PRIORITY,
    startsAt: new Date(sale.startsAt),
    endsAt: sale.endsAt ? new Date(sale.endsAt) : null,
    isActive: true,
  };
  const campaign = await tx.promotionCampaign.upsert({
    where: { slug },
    create: { ...data, slug },
    update: data,
  });
  await tx.productPromotion.upsert({
    where: { productId_campaignId: { productId: product.id, campaignId: campaign.id } },
    create: { productId: product.id, campaignId: campaign.id },
    update: {},
  });
}

async function syncCollections(tx: TransactionClient, productId: string, collectionIds: string[]) {
  if (collectionIds.length > 0) {
    const found = await tx.collection.count({ where: { id: { in: collectionIds } } });
    if (found !== collectionIds.length) {
      throw new DomainError("VALIDATION", "A selected collection no longer exists", {
        field: "collectionIds",
      });
    }
  }
  await tx.productCollection.deleteMany({
    where: { productId, collectionId: { notIn: collectionIds } },
  });
  const existing = await tx.productCollection.findMany({
    where: { productId },
    select: { collectionId: true },
  });
  const have = new Set(existing.map((row) => row.collectionId));
  for (const collectionId of collectionIds) {
    if (have.has(collectionId)) continue;
    const last = await tx.productCollection.aggregate({
      where: { collectionId },
      _max: { position: true },
    });
    await tx.productCollection.create({
      data: { productId, collectionId, position: (last._max.position ?? -1) + 1 },
    });
  }
}

/**
 * Applies the editor's variant list: updates existing rows, reactivates
 * matching inactive ones, creates new ones, and retires removed ones
 * (deleted when they have no history, deactivated otherwise). Stock changes
 * go through the ledger.
 */
async function syncVariants(
  tx: TransactionClient,
  productId: string,
  variants: ProductData["variants"],
  adminUserId: string | null,
  isNew: boolean,
) {
  const current = await tx.productVariant.findMany({
    where: { productId },
    include: { _count: { select: { orderItems: true, adjustments: true, cartItems: true } } },
  });
  const byId = new Map(current.map((variant) => [variant.id, variant]));
  const byCombo = new Map(
    current.map((variant) => [`${variant.color.toLowerCase()}|${variant.size}`, variant]),
  );

  // Resolve which existing row each input maps to.
  const plan = variants.map((input) => {
    if (input.id) {
      const row = byId.get(input.id);
      if (!row)
        throw new DomainError("VALIDATION", "A variant no longer exists. Reload the editor.");
      return { input, row };
    }
    const reuse = byCombo.get(`${input.color.toLowerCase()}|${input.size}`);
    return {
      input,
      row: reuse && !variants.some((other) => other.id === reuse.id) ? reuse : undefined,
    };
  });
  const kept = new Set(plan.flatMap((entry) => (entry.row ? [entry.row.id] : [])));

  // Retire rows that were removed from the editor.
  for (const row of current) {
    if (kept.has(row.id)) continue;
    const hasHistory =
      row._count.orderItems + row._count.adjustments + row._count.cartItems > 0 ||
      row.reservedStock > 0;
    if (hasHistory) {
      await tx.productVariant.update({
        where: { id: row.id },
        data: { isActive: false, archivedAt: row.archivedAt ?? new Date() },
      });
    } else {
      await tx.productVariant.delete({ where: { id: row.id } });
    }
  }

  // Two-phase update so swapped SKUs or size/colour pairs never collide mid-save.
  for (const { row } of plan) {
    if (row) {
      await tx.productVariant.update({
        where: { id: row.id },
        data: { sku: `__tmp_${row.id}`, size: `__tmp_${row.id}` },
      });
    }
  }

  for (const [position, { input, row }] of plan.entries()) {
    const fields = {
      color: input.color,
      colorHex: input.colorHex,
      size: input.size,
      sku: input.sku,
      price: input.price,
      compareAtPrice: input.compareAtPrice,
      lowStockThreshold: input.lowStockThreshold,
      isActive: input.isActive,
      archivedAt: input.isActive ? null : (row?.archivedAt ?? new Date()),
      position,
    };
    if (row) {
      await tx.productVariant.update({ where: { id: row.id }, data: fields });
      const delta = input.stock - row.stock;
      if (delta !== 0) {
        if (input.stock < row.reservedStock) {
          throw new DomainError(
            "VALIDATION",
            `Stock can't go below the ${row.reservedStock} units held by open checkouts`,
            {
              field: `variants.${position}.stock`,
            },
          );
        }
        await adjustStock(
          {
            variantId: row.id,
            delta,
            reason: "CORRECTION",
            note: "Set in the product editor",
            adminUserId: adminUserId ?? undefined,
          },
          tx,
        );
      }
    } else {
      const created = await tx.productVariant.create({ data: { ...fields, productId, stock: 0 } });
      if (input.stock > 0) {
        await adjustStock(
          {
            variantId: created.id,
            delta: input.stock,
            reason: "INITIAL_STOCK",
            note: isNew ? "Initial stock" : "Initial stock (new variant)",
            adminUserId: adminUserId ?? undefined,
          },
          tx,
        );
      }
    }
  }
}

export type SavedProduct = {
  id: string;
  slug: string;
  previousSlug: string | null;
  created: boolean;
};

/** Creates or updates a product and everything attached to it, atomically. */
export async function saveProduct(
  { id, data, adminUserId }: { id: string | null; data: ProductData; adminUserId: string | null },
  db: typeof prisma = prisma,
): Promise<SavedProduct> {
  try {
    return await db.$transaction(
      async (tx) => {
        const existing = id
          ? await tx.product.findUnique({
              where: { id },
              select: { id: true, slug: true, status: true, publishedAt: true },
            })
          : null;
        if (id && !existing) throw new DomainError("NOT_FOUND", "Product not found");
        await assertUniqueFields(tx, id, data);

        const [category, sizeGuide, currency] = await Promise.all([
          tx.productCategory.findUnique({ where: { id: data.categoryId }, select: { id: true } }),
          data.sizeGuideId
            ? tx.sizeGuide.findUnique({ where: { id: data.sizeGuideId }, select: { id: true } })
            : null,
          getSetting("shipping", tx).then((shipping) => shipping.currency),
        ]);
        if (!category)
          throw new DomainError("VALIDATION", "Choose a category", { field: "categoryId" });
        if (data.sizeGuideId && !sizeGuide)
          throw new DomainError("VALIDATION", "That size guide no longer exists", {
            field: "sizeGuideId",
          });

        const now = new Date();
        const fields = {
          name: data.name,
          slug: data.slug,
          shortDescription: data.shortDescription,
          description: data.description,
          categoryId: data.categoryId,
          sizeGuideId: data.sizeGuideId,
          tags: data.tags,
          basePrice: data.basePrice,
          compareAtPrice: data.compareAtPrice,
          currency,
          fit: data.fit,
          material: data.material,
          fabricWeightGsm: data.fabricWeightGsm,
          careInstructions: data.careInstructions,
          washFinish: data.washFinish,
          seoTitle: data.seoTitle,
          seoDescription: data.seoDescription,
          isFeatured: data.isFeatured,
          isNewArrival: data.isNewArrival,
          isBestSeller: data.isBestSeller,
          status: data.status,
          publishedAt:
            data.status === "PUBLISHED"
              ? (existing?.publishedAt ?? now)
              : (existing?.publishedAt ?? null),
          archivedAt: data.status === "ARCHIVED" ? now : null,
        } satisfies Prisma.ProductUncheckedUpdateInput;

        const product = existing
          ? await tx.product.update({
              where: { id: existing.id },
              data: fields,
              select: { id: true, slug: true, name: true, basePrice: true },
            })
          : await tx.product.create({
              data: fields,
              select: { id: true, slug: true, name: true, basePrice: true },
            });

        await syncVariants(tx, product.id, data.variants, adminUserId, !existing);
        await replaceProductImages(tx, product.id, data.images);
        await syncCollections(tx, product.id, data.collectionIds);
        await syncSale(tx, product, data.sale);
        // Store-wide and collection sales follow the product's collections.
        await syncProductCampaigns(tx, product.id);

        return {
          id: product.id,
          slug: product.slug,
          previousSlug: existing && existing.slug !== product.slug ? existing.slug : null,
          created: !existing,
        };
      },
      { timeout: 30_000 },
    );
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new DomainError(
        "CONFLICT",
        "Another product or variant already uses one of these values. Check the slug and SKUs.",
      );
    }
    throw error;
  }
}

async function uniqueSlug(base: string, db: DbClient) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
    if (!(await db.product.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  throw new DomainError("CONFLICT", "Couldn't find a free slug for the copy");
}

/** Copies a product as a new draft: details, variants (no stock), images, collections. */
export async function duplicateProduct(
  id: string,
  adminUserId: string | null,
  db: typeof prisma = prisma,
) {
  const source = await getProductForEditor(id, db);
  if (!source) throw new DomainError("NOT_FOUND", "Product not found");
  const slug = await uniqueSlug(`${source.slug}-copy`.slice(0, 110), db);
  const suffix =
    slug
      .slice(source.slug.length)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "") || "COPY";
  const data = productInputSchema.parse({
    ...source.values,
    name: `${source.values.name} (copy)`.slice(0, 120),
    slug,
    status: "DRAFT",
    sale: null,
    variants: source.values.variants
      .filter((variant) => variant.isActive)
      .map(({ id: _id, ...variant }) => ({
        ...variant,
        sku: `${variant.sku}-${suffix}`.slice(0, 48),
        stock: 0,
      })),
  });
  return saveProduct({ id: null, data, adminUserId }, db);
}

export type BulkStatusResult = {
  updated: Array<{ id: string; slug: string }>;
  skipped: Array<{ id: string; name: string; reason: string }>;
};

/** Publish / unpublish (draft) / archive / restore many products. */
export async function setProductsStatus(
  ids: readonly string[],
  status: ProductStatus,
  db: typeof prisma = prisma,
): Promise<BulkStatusResult> {
  const products = await db.product.findMany({
    where: { id: { in: [...ids] } },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      publishedAt: true,
      _count: { select: { variants: { where: { isActive: true } } } },
    },
  });
  const result: BulkStatusResult = { updated: [], skipped: [] };
  const now = new Date();
  for (const product of products) {
    if (product.status === status) continue;
    if (status === "PUBLISHED" && product._count.variants === 0) {
      result.skipped.push({ id: product.id, name: product.name, reason: "no active variants" });
      continue;
    }
    await db.product.update({
      where: { id: product.id },
      data: {
        status,
        publishedAt: status === "PUBLISHED" ? (product.publishedAt ?? now) : product.publishedAt,
        archivedAt: status === "ARCHIVED" ? now : null,
      },
    });
    result.updated.push({ id: product.id, slug: product.slug });
  }
  return result;
}

/** Bulk merchandising flags. */
export async function setProductsFlag(
  ids: readonly string[],
  flag: "isFeatured" | "isBestSeller" | "isNewArrival",
  value: boolean,
  db: DbClient = prisma,
) {
  const products = await db.product.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, slug: true },
  });
  await db.product.updateMany({
    where: { id: { in: products.map((product) => product.id) } },
    data: { [flag]: value },
  });
  return products;
}

/**
 * Permanently deletes a product that never sold and isn't live. Anything
 * with order or review history must be archived instead.
 */
export async function deleteProductPermanently(id: string, db: typeof prisma = prisma) {
  return db.$transaction(async (tx) => {
    const product = await tx.product.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        _count: { select: { orderItems: true, reviews: true } },
        variants: { select: { id: true, reservedStock: true } },
      },
    });
    if (!product) throw new DomainError("NOT_FOUND", "Product not found");
    if (product.status === "PUBLISHED")
      throw new DomainError("CONFLICT", "Unpublish or archive the product first.");
    if (product._count.orderItems > 0 || product._count.reviews > 0) {
      throw new DomainError(
        "CONFLICT",
        "This product has order or review history. Archive it instead to keep that history.",
      );
    }
    if (product.variants.some((variant) => variant.reservedStock > 0)) {
      throw new DomainError("CONFLICT", "Stock is held by an open checkout. Try again later.");
    }
    const variantIds = product.variants.map((variant) => variant.id);
    // The stock ledger of a never-sold product has no accounting value once it's gone.
    await tx.inventoryAdjustment.deleteMany({ where: { variantId: { in: variantIds } } });
    await tx.inventoryReservation.deleteMany({ where: { variantId: { in: variantIds } } });
    await tx.promotionCampaign.deleteMany({ where: { slug: productSaleSlug(id) } });
    await tx.product.delete({ where: { id } });
    return { id: product.id, name: product.name, slug: product.slug };
  });
}

function saleState(
  sale: { startsAt: Date; endsAt: Date | null } | undefined,
  now: number,
): "scheduled" | "live" | "ended" | null {
  if (!sale) return null;
  if (sale.startsAt.getTime() > now) return "scheduled";
  return !sale.endsAt || sale.endsAt.getTime() > now ? "live" : "ended";
}

export type AdminProductFilters = {
  q?: string;
  status?: ProductStatus | "";
  categoryId?: string;
  collectionId?: string;
  stock?: "" | "low" | "out";
  sort?: "updated" | "name" | "price" | "created";
  page?: number;
  pageSize?: number;
};

/** Products table data. Archived products show only when filtered for. */
export async function listAdminProducts(filters: AdminProductFilters, db: DbClient = prisma) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
  const q = filters.q?.trim();

  let stockIds: string[] | null = null;
  if (filters.stock) {
    const condition =
      filters.stock === "out"
        ? Prisma.sql`(v."stock" - v."reservedStock") <= 0`
        : Prisma.sql`(v."stock" - v."reservedStock") <= v."lowStockThreshold"`;
    const rows = await db.$queryRaw<Array<{ productId: string }>>`
      SELECT DISTINCT v."productId" FROM "ProductVariant" v
      WHERE v."isActive" AND ${condition}`;
    stockIds = rows.map((row) => row.productId);
  }

  const where: Prisma.ProductWhereInput = {
    ...(filters.status ? { status: filters.status } : { status: { not: "ARCHIVED" } }),
    ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
    ...(filters.collectionId
      ? { collections: { some: { collectionId: filters.collectionId } } }
      : {}),
    ...(stockIds ? { id: { in: stockIds } } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { slug: { contains: q, mode: "insensitive" } },
            { tags: { has: q.toLowerCase() } },
            { variants: { some: { sku: { contains: q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };
  const orderBy: Prisma.ProductOrderByWithRelationInput[] =
    filters.sort === "name"
      ? [{ name: "asc" }]
      : filters.sort === "price"
        ? [{ basePrice: "asc" }, { name: "asc" }]
        : filters.sort === "created"
          ? [{ createdAt: "desc" }]
          : [{ updatedAt: "desc" }];

  const [total, products, counts] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      orderBy: [...orderBy, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        basePrice: true,
        compareAtPrice: true,
        currency: true,
        isFeatured: true,
        isBestSeller: true,
        isNewArrival: true,
        updatedAt: true,
        category: { select: { name: true } },
        images: {
          orderBy: { position: "asc" },
          take: 1,
          select: { mediaAsset: { select: { url: true } } },
        },
        variants: {
          where: { isActive: true },
          select: { stock: true, reservedStock: true, lowStockThreshold: true },
        },
        _count: { select: { images: true, orderItems: true } },
        promotions: {
          where: { campaign: { slug: { startsWith: "product-sale-" } } },
          select: { campaign: { select: { startsAt: true, endsAt: true } } },
        },
      },
    }),
    db.product.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);

  const now = Date.now();
  return {
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    statusCounts: Object.fromEntries(counts.map((row) => [row.status, row._count._all])) as Partial<
      Record<ProductStatus, number>
    >,
    rows: products.map((product) => {
      const available = product.variants.map((variant) =>
        Math.max(0, variant.stock - variant.reservedStock),
      );
      const sale = product.promotions[0]?.campaign;
      return {
        id: product.id,
        name: product.name,
        slug: product.slug,
        status: product.status,
        category: product.category.name,
        basePrice: product.basePrice,
        currency: product.currency,
        flags: {
          featured: product.isFeatured,
          bestSeller: product.isBestSeller,
          newArrival: product.isNewArrival,
        },
        variants: product.variants.length,
        available: available.reduce((sum, value) => sum + value, 0),
        lowStock: product.variants.filter(
          (variant, index) => (available[index] ?? 0) <= variant.lowStockThreshold,
        ).length,
        imageCount: product._count.images,
        hasOrders: product._count.orderItems > 0,
        imageUrl: product.images[0]?.mediaAsset.url ?? null,
        sale: saleState(sale, now),
        updatedAt: product.updatedAt.toISOString(),
      };
    }),
  };
}
