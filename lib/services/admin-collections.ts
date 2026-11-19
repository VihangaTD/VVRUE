import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import { DomainError, isUniqueConstraintError } from "@/lib/services/errors";
import { mediaListSelect, toMediaItem } from "@/lib/services/media";
import type { collectionInputSchema } from "@/lib/validations/product";
import type { z } from "zod";

type CollectionData = z.output<typeof collectionInputSchema>;

export async function listAdminCollections(db: DbClient = prisma) {
  const rows = await db.collection.findMany({
    orderBy: [{ position: "asc" }, { name: "asc" }],
    include: {
      heroImage: { select: mediaListSelect },
      _count: { select: { products: true, homepageSections: true } },
      products: {
        where: { product: { status: "PUBLISHED", isActive: true } },
        select: { productId: true },
      },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    isActive: row.isActive,
    isFeatured: row.isFeatured,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    position: row.position,
    productCount: row._count.products,
    liveProductCount: row.products.length,
    homepageSections: row._count.homepageSections,
    heroImage: row.heroImage ? toMediaItem(row.heroImage) : null,
  }));
}

export type AdminCollection = Awaited<ReturnType<typeof listAdminCollections>>[number];

export async function saveCollection(
  id: string | null,
  data: CollectionData,
  db: DbClient = prisma,
) {
  if (data.heroImageId) {
    const image = await db.mediaAsset.findUnique({
      where: { id: data.heroImageId },
      select: { resourceType: true, status: true },
    });
    if (!image || image.resourceType !== "IMAGE")
      throw new DomainError("VALIDATION", "Choose an image for the hero", { field: "heroImageId" });
  }
  const owner = await db.collection.findUnique({
    where: { slug: data.slug },
    select: { id: true },
  });
  if (owner && owner.id !== id)
    throw new DomainError("VALIDATION", "Another collection uses this slug", { field: "slug" });
  try {
    if (id) {
      const before = await db.collection.findUnique({ where: { id }, select: { slug: true } });
      if (!before) throw new DomainError("NOT_FOUND", "Collection not found");
      const row = await db.collection.update({
        where: { id },
        data,
        select: { id: true, slug: true },
      });
      return { ...row, previousSlug: before.slug !== row.slug ? before.slug : null };
    }
    const last = await db.collection.aggregate({ _max: { position: true } });
    const row = await db.collection.create({
      data: { ...data, position: (last._max.position ?? -1) + 1 },
      select: { id: true, slug: true },
    });
    return { ...row, previousSlug: null };
  } catch (error) {
    if (isUniqueConstraintError(error))
      throw new DomainError("VALIDATION", "Another collection uses this slug", { field: "slug" });
    throw error;
  }
}

/** Moves a collection one place up or down in the storefront order. */
export async function moveCollection(
  id: string,
  direction: "up" | "down",
  db: typeof prisma = prisma,
) {
  return db.$transaction(async (tx) => {
    const all = await tx.collection.findMany({
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { id: true },
    });
    const index = all.findIndex((row) => row.id === id);
    if (index < 0) throw new DomainError("NOT_FOUND", "Collection not found");
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= all.length) return false;
    const order = [...all];
    const [moved] = order.splice(index, 1);
    if (moved) order.splice(target, 0, moved);
    for (const [position, row] of order.entries()) {
      await tx.collection.update({ where: { id: row.id }, data: { position } });
    }
    return true;
  });
}

/**
 * Deletes a collection (product links go with it; products themselves are
 * untouched). Collections used on the homepage must be swapped out there, or
 * deactivated instead, so a homepage section never silently empties.
 */
export async function deleteCollection(id: string, db: DbClient = prisma) {
  const collection = await db.collection.findUnique({
    where: { id },
    select: { id: true, name: true, slug: true, _count: { select: { homepageSections: true } } },
  });
  if (!collection) throw new DomainError("NOT_FOUND", "Collection not found");
  if (collection._count.homepageSections > 0) {
    throw new DomainError(
      "CONFLICT",
      "This collection is used on the homepage. Change those sections first, or deactivate it instead.",
    );
  }
  await db.collection.delete({ where: { id } });
  return collection;
}
