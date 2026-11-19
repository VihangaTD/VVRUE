import "server-only";

import { logger } from "@/lib/observability/logger";
import { prisma } from "@/lib/db/prisma";
import type { DbClient, TransactionClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { MediaStatus, ProductImageType } from "@/lib/generated/prisma/enums";
import {
  destroyResource,
  fetchResource,
  isOwnPublicId,
  type CloudinaryConfig,
} from "@/lib/media/cloudinary";
import { checkStoredAsset, FOLDER_PATTERN, type MediaKind } from "@/lib/media/rules";
import { DomainError } from "@/lib/services/errors";

const usageCountSelect = {
  productImages: true,
  collections: true,
  categories: true,
  homepageSections: true,
  homepageSectionsMobile: true,
  banners: true,
} as const;

export const mediaListSelect = {
  id: true,
  provider: true,
  storageKey: true,
  url: true,
  resourceType: true,
  format: true,
  width: true,
  height: true,
  bytes: true,
  durationSeconds: true,
  alt: true,
  folder: true,
  originalFilename: true,
  status: true,
  createdAt: true,
  _count: { select: usageCountSelect },
} satisfies Prisma.MediaAssetSelect;

type MediaRow = Prisma.MediaAssetGetPayload<{ select: typeof mediaListSelect }>;

export type MediaItem = Omit<MediaRow, "_count" | "createdAt"> & {
  createdAt: string;
  usageCount: number;
};

export function toMediaItem(row: MediaRow): MediaItem {
  const { _count, createdAt, ...rest } = row;
  return {
    ...rest,
    createdAt: createdAt.toISOString(),
    usageCount: Object.values(_count).reduce((sum, value) => sum + value, 0),
  };
}

export type MediaListQuery = {
  status?: MediaStatus;
  folder?: string | null;
  kind?: "IMAGE" | "VIDEO";
  q?: string;
  page?: number;
  pageSize?: number;
};

export async function listMedia(query: MediaListQuery = {}, db: DbClient = prisma) {
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 48));
  const q = query.q?.trim();
  const where: Prisma.MediaAssetWhereInput = {
    status: query.status ?? "ACTIVE",
    ...(query.folder ? { folder: query.folder } : {}),
    ...(query.kind ? { resourceType: query.kind } : {}),
    ...(q
      ? {
          OR: [
            { alt: { contains: q, mode: "insensitive" } },
            { originalFilename: { contains: q, mode: "insensitive" } },
            { storageKey: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.mediaAsset.count({ where }),
    db.mediaAsset.findMany({
      where,
      select: mediaListSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    items: rows.map(toMediaItem),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function listMediaFolders(db: DbClient = prisma) {
  const groups = await db.mediaAsset.groupBy({
    by: ["folder"],
    where: { status: "ACTIVE" },
    _count: { _all: true },
    orderBy: { folder: "asc" },
  });
  return groups.map((group) => ({ folder: group.folder, count: group._count._all }));
}

/** Where an asset is used, for the details panel and delete checks. */
export async function getMediaUsage(id: string, db: DbClient = prisma) {
  const asset = await db.mediaAsset.findUnique({
    where: { id },
    select: {
      productImages: { select: { product: { select: { id: true, name: true } } } },
      collections: { select: { id: true, name: true } },
      categories: { select: { id: true, name: true } },
      homepageSections: { select: { id: true, type: true } },
      homepageSectionsMobile: { select: { id: true, type: true } },
      banners: { select: { id: true, message: true, placement: true } },
    },
  });
  if (!asset) return null;
  const uses = [
    ...asset.productImages.map((row) => ({
      kind: "Product",
      label: row.product.name,
      href: `/admin/products/${row.product.id}/edit#images`,
    })),
    ...asset.collections.map((row) => ({ kind: "Collection", label: row.name, href: null })),
    ...asset.categories.map((row) => ({ kind: "Category", label: row.name, href: null })),
    ...[...asset.homepageSections, ...asset.homepageSectionsMobile].map((row) => ({
      kind: "Homepage",
      label: row.type.toLowerCase().replace(/_/g, " "),
      href: "/admin/content/homepage",
    })),
    ...asset.banners.map((row) => ({
      kind: "Banner",
      label: row.message,
      href: row.placement === "ANNOUNCEMENT_BAR" ? "/admin/content/announcements" : null,
    })),
  ];
  return uses;
}

export type RegisterUploadInput = {
  publicId: string;
  kind: MediaKind;
  folder: string;
  originalFilename?: string | null;
  alt?: string | null;
  uploadedById: string | null;
};

/**
 * Records an upload after confirming it with Cloudinary's Admin API, so the
 * stored metadata (format, size, dimensions) is Cloudinary's, not the
 * browser's. Assets that break the type/size rules are deleted again.
 */
export async function registerUpload(
  input: RegisterUploadInput,
  { config, db = prisma }: { config: CloudinaryConfig; db?: DbClient },
) {
  if (!isOwnPublicId(config, input.publicId)) {
    throw new DomainError("VALIDATION", "That upload doesn't belong to this store.");
  }
  if (!FOLDER_PATTERN.test(input.folder)) throw new DomainError("VALIDATION", "Invalid folder.");

  const resource = await fetchResource(config, { kind: input.kind, publicId: input.publicId });
  if (!resource) throw new DomainError("NOT_FOUND", "Upload not found. Try uploading again.");

  const problem = checkStoredAsset({
    resourceType: resource.resource_type,
    format: resource.format,
    bytes: resource.bytes,
  });
  if (problem) {
    await destroyResource(config, { kind: input.kind, publicId: input.publicId });
    throw new DomainError("VALIDATION", problem);
  }

  const data = {
    url: resource.secure_url,
    resourceType: input.kind === "video" ? ("VIDEO" as const) : ("IMAGE" as const),
    format: resource.format ?? null,
    width: resource.width ?? null,
    height: resource.height ?? null,
    bytes: resource.bytes ?? null,
    durationSeconds: resource.duration ?? null,
    version: resource.version ?? null,
    folder: input.folder,
    originalFilename: input.originalFilename?.slice(0, 200) ?? null,
  };
  const row = await db.mediaAsset.upsert({
    where: { provider_storageKey: { provider: "CLOUDINARY", storageKey: resource.public_id } },
    create: {
      ...data,
      provider: "CLOUDINARY",
      storageKey: resource.public_id,
      alt: input.alt?.trim() || null,
      uploadedById: input.uploadedById,
    },
    update: data,
    select: mediaListSelect,
  });
  return toMediaItem(row);
}

export async function updateMedia(
  id: string,
  changes: { alt?: string | null; folder?: string },
  db: DbClient = prisma,
) {
  if (changes.folder !== undefined && !FOLDER_PATTERN.test(changes.folder)) {
    throw new DomainError("VALIDATION", "Invalid folder.");
  }
  const before = await db.mediaAsset.findUnique({
    where: { id },
    select: { alt: true, folder: true },
  });
  if (!before) throw new DomainError("NOT_FOUND", "Media not found.");
  const row = await db.mediaAsset.update({
    where: { id },
    data: {
      ...(changes.alt !== undefined ? { alt: changes.alt?.trim() || null } : {}),
      ...(changes.folder !== undefined ? { folder: changes.folder } : {}),
    },
    select: mediaListSelect,
  });
  return { before, item: toMediaItem(row) };
}

export async function setMediaStatus(id: string, status: MediaStatus, db: DbClient = prisma) {
  const row = await db.mediaAsset.update({
    where: { id },
    data: { status, archivedAt: status === "ARCHIVED" ? new Date() : null },
    select: mediaListSelect,
  });
  return toMediaItem(row);
}

/**
 * Permanently deletes an unused asset (Cloudinary first, then the record).
 * Anything still referenced must be replaced first, or archived instead.
 */
export async function deleteMedia(
  id: string,
  { config, db = prisma }: { config: CloudinaryConfig | null; db?: typeof prisma },
): Promise<{ item: MediaItem; storageCleanup: "done" | "failed" | "not-needed" }> {
  // 1. Lock the row, re-count references, and delete the record atomically,
  //    so nothing can start using the file between the check and the delete.
  const item = await db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "MediaAsset" WHERE "id" = ${id} FOR UPDATE`;
    if (locked.length === 0) throw new DomainError("NOT_FOUND", "Media not found.");
    const asset = await tx.mediaAsset.findUniqueOrThrow({ where: { id }, select: mediaListSelect });
    const current = toMediaItem(asset);
    if (current.usageCount > 0) {
      throw new DomainError(
        "CONFLICT",
        `This file is used in ${current.usageCount} place${current.usageCount === 1 ? "" : "s"}. Replace it there first, or archive it instead.`,
      );
    }
    if (asset.provider === "CLOUDINARY" && !config) {
      throw new DomainError(
        "UNAVAILABLE",
        "Cloudinary isn't configured, so the file can't be deleted.",
      );
    }
    await tx.mediaAsset.delete({ where: { id } });
    return current;
  });

  // 2. Remove the file from Cloudinary. If that fails the record is already
  //    gone, so the worst case is an orphaned file, never a broken image.
  if (item.provider !== "CLOUDINARY" || !config) return { item, storageCleanup: "not-needed" };
  try {
    await destroyResource(config, {
      kind: item.resourceType === "VIDEO" ? "video" : "image",
      publicId: item.storageKey,
    });
    return { item, storageCleanup: "done" };
  } catch (error) {
    logger.error("[media] Cloudinary delete failed; file is orphaned", item.storageKey, error);
    return { item, storageCleanup: "failed" };
  }
}

export type ProductImageInput = {
  mediaAssetId: string;
  type: ProductImageType;
  color: string | null;
  alt: string;
};

/**
 * Replaces a product's gallery inside an existing transaction (also used by
 * the product editor so images save atomically with the rest of the product).
 */
export async function replaceProductImages(
  tx: TransactionClient,
  productId: string,
  images: readonly ProductImageInput[],
) {
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: { id: true, slug: true, images: { select: { mediaAssetId: true } } },
  });
  if (!product) throw new DomainError("NOT_FOUND", "Product not found.");

  const ids = [...new Set(images.map((image) => image.mediaAssetId))];
  if (ids.length !== images.length)
    throw new DomainError("VALIDATION", "Each image can only be used once.");
  const existing = new Set(product.images.map((image) => image.mediaAssetId));
  const assets = await tx.mediaAsset.findMany({
    where: { id: { in: ids } },
    select: { id: true, status: true, resourceType: true },
  });
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  for (const id of ids) {
    const asset = byId.get(id);
    if (!asset) throw new DomainError("VALIDATION", "One of the images no longer exists.");
    if (asset.resourceType !== "IMAGE")
      throw new DomainError("VALIDATION", "Product galleries take images only.");
    // Archived files may stay where they are, but can't be newly attached.
    if (asset.status === "ARCHIVED" && !existing.has(id)) {
      throw new DomainError("VALIDATION", "Archived files can't be added. Restore them first.");
    }
  }

  await tx.productImage.deleteMany({ where: { productId } });
  if (images.length > 0) {
    await tx.productImage.createMany({
      data: images.map((image, position) => ({
        productId,
        mediaAssetId: image.mediaAssetId,
        type: image.type,
        color: image.color?.trim() || null,
        alt: image.alt.trim(),
        position,
      })),
    });
  }
  return { slug: product.slug, before: product.images.length, after: images.length };
}

/** Replaces a product's gallery with the given ordered list. */
export async function setProductImages(
  productId: string,
  images: readonly ProductImageInput[],
  db: typeof prisma = prisma,
) {
  return db.$transaction((tx) => replaceProductImages(tx, productId, images));
}
