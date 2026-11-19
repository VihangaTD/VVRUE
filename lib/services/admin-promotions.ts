import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient, TransactionClient } from "@/lib/db/types";
import { Prisma } from "@/lib/generated/prisma/client";
import { DomainError } from "@/lib/services/errors";
import {
  PRODUCT_SALE_PREFIX,
  promotionState,
  type CampaignData,
  type DiscountCodeData,
} from "@/lib/validations/discounts";

/**
 * Admin management of automatic sales (PromotionCampaign) and discount codes
 * (Discount). Pricing reads campaigns only through ProductPromotion, so
 * collection-wide and store-wide sales keep those rows in sync here.
 */

// -----------------------------------------------------------------------------
// Automatic sales: target sync
// -----------------------------------------------------------------------------

/** Product ids a campaign should cover right now (null for explicit PRODUCTS campaigns). */
async function scopedProductIds(
  tx: DbClient,
  campaign: { id: string; appliesTo: "ALL" | "PRODUCTS" | "COLLECTIONS" },
): Promise<string[] | null> {
  if (campaign.appliesTo === "PRODUCTS") return null;
  if (campaign.appliesTo === "ALL") {
    return (await tx.product.findMany({ select: { id: true } })).map((row) => row.id);
  }
  const rows = await tx.productCollection.findMany({
    where: { collection: { promotions: { some: { campaignId: campaign.id } } } },
    select: { productId: true },
    distinct: ["productId"],
  });
  return rows.map((row) => row.productId);
}

/** Rewrites a campaign's ProductPromotion rows to match its scope. */
export async function syncCampaignProducts(tx: TransactionClient, campaignId: string) {
  const campaign = await tx.promotionCampaign.findUniqueOrThrow({
    where: { id: campaignId },
    select: { id: true, appliesTo: true },
  });
  const wanted = await scopedProductIds(tx, campaign);
  if (wanted === null) return;
  const wantedSet = new Set(wanted);
  const current = await tx.productPromotion.findMany({
    where: { campaignId },
    select: { productId: true },
  });
  const stale = current.map((row) => row.productId).filter((id) => !wantedSet.has(id));
  if (stale.length) {
    await tx.productPromotion.deleteMany({ where: { campaignId, productId: { in: stale } } });
  }
  await tx.productPromotion.createMany({
    data: wanted.map((productId) => ({ productId, campaignId })),
    skipDuplicates: true,
  });
}

/**
 * Keeps one product's membership in store-wide and collection sales current.
 * Called after a product is created or its collections change.
 */
export async function syncProductCampaigns(tx: TransactionClient, productId: string) {
  const [campaigns, memberships] = await Promise.all([
    tx.promotionCampaign.findMany({
      where: { appliesTo: { in: ["ALL", "COLLECTIONS"] } },
      select: { id: true, appliesTo: true, collections: { select: { collectionId: true } } },
    }),
    tx.productCollection.findMany({ where: { productId }, select: { collectionId: true } }),
  ]);
  const inCollections = new Set(memberships.map((row) => row.collectionId));
  for (const campaign of campaigns) {
    const covers =
      campaign.appliesTo === "ALL" ||
      campaign.collections.some((entry) => inCollections.has(entry.collectionId));
    if (covers) {
      await tx.productPromotion.createMany({
        data: [{ productId, campaignId: campaign.id }],
        skipDuplicates: true,
      });
    } else {
      await tx.productPromotion.deleteMany({ where: { productId, campaignId: campaign.id } });
    }
  }
}

// -----------------------------------------------------------------------------
// Automatic sales: CRUD
// -----------------------------------------------------------------------------

export const isProductSale = (slug: string) => slug.startsWith(PRODUCT_SALE_PREFIX);

export async function listCampaigns(db: DbClient = prisma, now = new Date()) {
  const rows = await db.promotionCampaign.findMany({
    orderBy: [{ isActive: "desc" }, { startsAt: "desc" }],
    include: {
      _count: { select: { products: true, collections: true } },
      products: isProductSaleSelect,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    type: row.type,
    value: row.value,
    priority: row.priority,
    appliesTo: row.appliesTo,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt?.toISOString() ?? null,
    isActive: row.isActive,
    state: promotionState(row, now),
    productCount: row._count.products,
    collectionCount: row._count.collections,
    /** Sales set in the product editor; edited there, not here. */
    productSale: isProductSale(row.slug) ? (row.products[0]?.product ?? null) : null,
  }));
}

const isProductSaleSelect = {
  take: 1,
  select: { product: { select: { id: true, name: true } } },
} satisfies Prisma.PromotionCampaign$productsArgs;

export type CampaignRow = Awaited<ReturnType<typeof listCampaigns>>[number];

export async function getCampaignForEditor(id: string, db: DbClient = prisma) {
  const row = await db.promotionCampaign.findUnique({
    where: { id },
    include: {
      products: { select: { productId: true } },
      collections: { select: { collectionId: true } },
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    productSale: isProductSale(row.slug),
    values: {
      name: row.name,
      slug: row.slug,
      description: row.description ?? "",
      type: row.type,
      percent: row.type === "PERCENTAGE" ? row.value : null,
      amount: row.type === "FIXED_AMOUNT" ? (row.value / 100).toFixed(2) : "",
      priority: row.priority,
      appliesTo: row.appliesTo,
      productIds: row.appliesTo === "PRODUCTS" ? row.products.map((entry) => entry.productId) : [],
      collectionIds: row.collections.map((entry) => entry.collectionId),
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt?.toISOString() ?? "",
      isActive: row.isActive,
    },
  };
}

async function assertTargetsExist(
  db: DbClient,
  data: { appliesTo: string; productIds: string[]; collectionIds: string[] },
) {
  if (data.appliesTo === "PRODUCTS") {
    const found = await db.product.count({ where: { id: { in: data.productIds } } });
    if (found !== new Set(data.productIds).size) {
      throw new DomainError("VALIDATION", "A chosen product no longer exists", {
        field: "productIds",
      });
    }
  }
  if (data.appliesTo === "COLLECTIONS") {
    const found = await db.collection.count({ where: { id: { in: data.collectionIds } } });
    if (found !== new Set(data.collectionIds).size) {
      throw new DomainError("VALIDATION", "A chosen collection no longer exists", {
        field: "collectionIds",
      });
    }
  }
}

export async function saveCampaign(
  { id, data }: { id: string | null; data: CampaignData },
  db: typeof prisma = prisma,
) {
  const value = data.type === "PERCENTAGE" ? (data.percent ?? 0) : (data.amount ?? 0);
  return db.$transaction(
    async (tx) => {
      if (id) {
        const existing = await tx.promotionCampaign.findUnique({
          where: { id },
          select: { slug: true },
        });
        if (!existing) throw new DomainError("NOT_FOUND", "Sale not found");
        if (isProductSale(existing.slug)) {
          throw new DomainError("CONFLICT", "Edit this sale in the product editor.");
        }
      }
      const clash = await tx.promotionCampaign.findFirst({
        where: { slug: data.slug, ...(id ? { NOT: { id } } : {}) },
        select: { id: true },
      });
      if (clash) {
        throw new DomainError("VALIDATION", "Another sale uses that URL name", { field: "slug" });
      }
      await assertTargetsExist(tx, data);

      const columns = {
        name: data.name,
        slug: data.slug,
        description: data.description,
        type: data.type,
        value,
        priority: data.priority,
        appliesTo: data.appliesTo,
        startsAt: new Date(data.startsAt),
        endsAt: data.endsAt ? new Date(data.endsAt) : null,
        isActive: data.isActive,
      };
      const campaign = id
        ? await tx.promotionCampaign.update({ where: { id }, data: columns })
        : await tx.promotionCampaign.create({ data: columns });

      await tx.promotionCollection.deleteMany({ where: { campaignId: campaign.id } });
      if (data.appliesTo === "COLLECTIONS") {
        await tx.promotionCollection.createMany({
          data: data.collectionIds.map((collectionId) => ({
            campaignId: campaign.id,
            collectionId,
          })),
        });
      }
      if (data.appliesTo === "PRODUCTS") {
        await tx.productPromotion.deleteMany({
          where: { campaignId: campaign.id, productId: { notIn: data.productIds } },
        });
        await tx.productPromotion.createMany({
          data: data.productIds.map((productId) => ({ productId, campaignId: campaign.id })),
          skipDuplicates: true,
        });
      } else {
        await syncCampaignProducts(tx, campaign.id);
      }
      const productCount = await tx.productPromotion.count({ where: { campaignId: campaign.id } });
      return { id: campaign.id, name: campaign.name, created: !id, productCount };
    },
    { timeout: 30_000 },
  );
}

export async function setCampaignActive(id: string, isActive: boolean, db: DbClient = prisma) {
  const row = await db.promotionCampaign.findUnique({ where: { id }, select: { slug: true } });
  if (!row) throw new DomainError("NOT_FOUND", "Sale not found");
  if (isProductSale(row.slug)) {
    throw new DomainError("CONFLICT", "Edit this sale in the product editor.");
  }
  return db.promotionCampaign.update({
    where: { id },
    data: { isActive },
    select: { id: true, name: true },
  });
}

/**
 * Deletes a sale. Order lines keep their snapshot prices, so history is
 * unaffected; codes and banners linked to it are unlinked by the schema.
 */
export async function deleteCampaign(id: string, db: DbClient = prisma) {
  const row = await db.promotionCampaign.findUnique({ where: { id }, select: { slug: true } });
  if (!row) throw new DomainError("NOT_FOUND", "Sale not found");
  if (isProductSale(row.slug)) {
    throw new DomainError("CONFLICT", "Remove this sale in the product editor.");
  }
  return db.promotionCampaign.delete({ where: { id }, select: { id: true, name: true } });
}

// -----------------------------------------------------------------------------
// Discount codes
// -----------------------------------------------------------------------------

export async function listDiscountCodes(db: DbClient = prisma, now = new Date()) {
  const rows = await db.discount.findMany({
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
    include: { _count: { select: { products: true, collections: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    description: row.description,
    type: row.type,
    value: row.value,
    currency: row.currency,
    appliesTo: row.appliesTo,
    targetCount: row._count.products + row._count.collections,
    minimumSubtotal: row.minimumSubtotal,
    maxDiscountAmount: row.maxDiscountAmount,
    usageCount: row.usageCount,
    usageLimit: row.usageLimit,
    perCustomerLimit: row.perCustomerLimit,
    firstOrderOnly: row.firstOrderOnly,
    excludeSaleItems: row.excludeSaleItems,
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    isActive: row.isActive,
    state: promotionState(row, now),
  }));
}

export type DiscountCodeRow = Awaited<ReturnType<typeof listDiscountCodes>>[number];

export async function getDiscountForEditor(id: string, db: DbClient = prisma) {
  const row = await db.discount.findUnique({
    where: { id },
    include: {
      products: { select: { productId: true } },
      collections: { select: { collectionId: true } },
      _count: { select: { redemptions: true } },
    },
  });
  if (!row) return null;
  const money = (amount: number | null) => (amount === null ? "" : (amount / 100).toFixed(2));
  return {
    id: row.id,
    usageCount: row.usageCount,
    redemptions: row._count.redemptions,
    values: {
      code: row.code,
      description: row.description ?? "",
      type: row.type,
      percent: row.type === "PERCENTAGE" ? row.value : null,
      amount: row.type === "FIXED_AMOUNT" ? money(row.value) : "",
      appliesTo: row.appliesTo,
      productIds: row.products.map((entry) => entry.productId),
      collectionIds: row.collections.map((entry) => entry.collectionId),
      excludeSaleItems: row.excludeSaleItems,
      minimumSubtotal: money(row.minimumSubtotal),
      maxDiscountAmount: money(row.maxDiscountAmount),
      usageLimit: row.usageLimit,
      perCustomerLimit: row.perCustomerLimit,
      firstOrderOnly: row.firstOrderOnly,
      startsAt: row.startsAt?.toISOString() ?? "",
      endsAt: row.endsAt?.toISOString() ?? "",
      isActive: row.isActive,
    },
  };
}

export async function saveDiscountCode(
  { id, data, currency }: { id: string | null; data: DiscountCodeData; currency: string },
  db: typeof prisma = prisma,
) {
  const value =
    data.type === "PERCENTAGE"
      ? (data.percent ?? 0)
      : data.type === "FIXED_AMOUNT"
        ? (data.amount ?? 0)
        : 0;
  return db
    .$transaction(async (tx) => {
      const clash = await tx.discount.findFirst({
        where: { code: data.code, ...(id ? { NOT: { id } } : {}) },
        select: { id: true },
      });
      if (clash) {
        throw new DomainError("VALIDATION", "Another discount already uses that code", {
          field: "code",
        });
      }
      if (id) {
        const existing = await tx.discount.findUnique({
          where: { id },
          select: { usageCount: true },
        });
        if (!existing) throw new DomainError("NOT_FOUND", "Discount not found");
        if (data.usageLimit !== null && data.usageLimit < existing.usageCount) {
          throw new DomainError(
            "VALIDATION",
            `It has already been used ${existing.usageCount} times`,
            { field: "usageLimit" },
          );
        }
      }
      await assertTargetsExist(tx, data);

      const columns = {
        code: data.code,
        description: data.description,
        type: data.type,
        value,
        currency: data.type === "FIXED_AMOUNT" ? currency : null,
        appliesTo: data.appliesTo,
        excludeSaleItems: data.excludeSaleItems,
        minimumSubtotal: data.minimumSubtotal,
        maxDiscountAmount: data.type === "PERCENTAGE" ? data.maxDiscountAmount : null,
        usageLimit: data.usageLimit,
        perCustomerLimit: data.perCustomerLimit,
        firstOrderOnly: data.firstOrderOnly,
        startsAt: data.startsAt ? new Date(data.startsAt) : null,
        endsAt: data.endsAt ? new Date(data.endsAt) : null,
        isActive: data.isActive,
      };
      const discount = id
        ? await tx.discount.update({ where: { id }, data: columns })
        : await tx.discount.create({ data: columns });

      await tx.discountProduct.deleteMany({ where: { discountId: discount.id } });
      await tx.discountCollection.deleteMany({ where: { discountId: discount.id } });
      if (data.appliesTo === "PRODUCTS") {
        await tx.discountProduct.createMany({
          data: data.productIds.map((productId) => ({ discountId: discount.id, productId })),
        });
      }
      if (data.appliesTo === "COLLECTIONS") {
        await tx.discountCollection.createMany({
          data: data.collectionIds.map((collectionId) => ({
            discountId: discount.id,
            collectionId,
          })),
        });
      }
      return { id: discount.id, code: discount.code, created: !id };
    })
    .catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new DomainError("VALIDATION", "Another discount already uses that code", {
          field: "code",
        });
      }
      throw error;
    });
}

export async function setDiscountActive(id: string, isActive: boolean, db: DbClient = prisma) {
  const row = await db.discount.findUnique({ where: { id }, select: { id: true } });
  if (!row) throw new DomainError("NOT_FOUND", "Discount not found");
  return db.discount.update({
    where: { id },
    data: { isActive },
    select: { id: true, code: true },
  });
}

/**
 * Deletes a code that was never redeemed. Used codes are kept (orders
 * reference them) and should be disabled instead.
 */
export async function deleteDiscountCode(id: string, db: DbClient = prisma) {
  const row = await db.discount.findUnique({
    where: { id },
    select: { code: true, _count: { select: { redemptions: true } } },
  });
  if (!row) throw new DomainError("NOT_FOUND", "Discount not found");
  if (row._count.redemptions > 0) {
    throw new DomainError(
      "CONFLICT",
      "This code has been used on orders, so it can't be deleted. Disable it instead.",
    );
  }
  return db.discount.delete({ where: { id }, select: { id: true, code: true } });
}

/** Light product/collection lists for pickers. */
export async function searchPickerProducts(query: string, db: DbClient = prisma) {
  const q = query.trim();
  return db.product.findMany({
    where: {
      status: { not: "ARCHIVED" },
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { slug: { contains: q, mode: "insensitive" } },
              { variants: { some: { sku: { contains: q, mode: "insensitive" } } } },
            ],
          }
        : {}),
    },
    orderBy: { name: "asc" },
    take: 20,
    select: { id: true, name: true, status: true },
  });
}

export async function getPickerProducts(ids: readonly string[], db: DbClient = prisma) {
  if (ids.length === 0) return [];
  const rows = await db.product.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, name: true, status: true },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

export async function listPickerCollections(db: DbClient = prisma) {
  return db.collection.findMany({
    orderBy: [{ position: "asc" }, { name: "asc" }],
    select: { id: true, name: true, slug: true, isActive: true },
  });
}
