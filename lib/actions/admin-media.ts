"use server";

import { updateTag } from "next/cache";
import { z } from "zod";

import { adminAction } from "@/lib/auth/admin-action";
import { CACHE_TAGS, productTag } from "@/lib/cache-tags";
import { createUploadTicket, getCloudinaryConfig } from "@/lib/media/cloudinary";
import {
  checkFile,
  FOLDER_PATTERN,
  kindForMimeType,
  MAX_FILES_PER_BATCH,
  normalizeFolder,
} from "@/lib/media/rules";
import { DomainError } from "@/lib/services/errors";
import {
  deleteMedia,
  getMediaUsage,
  listMedia,
  listMediaFolders,
  registerUpload,
  setMediaStatus,
  setProductImages,
  updateMedia,
} from "@/lib/services/media";
import { idSchema } from "@/lib/validations/common";

const folderSchema = z
  .string()
  .max(120)
  .transform(normalizeFolder)
  .refine(
    (value) => FOLDER_PATTERN.test(value),
    "Use letters, numbers, and dashes (up to 3 levels).",
  );

const altSchema = z.string().trim().max(250, "Keep alt text under 250 characters.");

function requireCloudinary() {
  const config = getCloudinaryConfig();
  if (!config) {
    throw new DomainError(
      "UNAVAILABLE",
      "Cloudinary isn't configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.",
    );
  }
  return config;
}

/**
 * Signs one direct upload per file. The browser sends each file straight to
 * Cloudinary with its ticket; the API secret never leaves the server.
 */
export const createUploadTicketsAction = adminAction(
  z.object({
    folder: folderSchema,
    files: z
      .array(
        z.object({
          name: z.string().max(255),
          type: z.string().max(100),
          size: z.number().int().nonnegative(),
        }),
      )
      .min(1)
      .max(MAX_FILES_PER_BATCH, `Upload up to ${MAX_FILES_PER_BATCH} files at a time.`),
  }),
  async ({ folder, files }) => {
    const config = requireCloudinary();
    return files.map((file) => {
      const problem = checkFile(file);
      const kind = kindForMimeType(file.type);
      if (problem || !kind)
        return { name: file.name, error: problem ?? "Unsupported file." } as const;
      return {
        name: file.name,
        error: null,
        ticket: createUploadTicket(config, { kind, folder }),
      } as const;
    });
  },
);

/** Confirms an upload with Cloudinary and adds it to the library. */
export const registerUploadAction = adminAction(
  z.object({
    publicId: z.string().min(1).max(255),
    kind: z.enum(["image", "video"]),
    folder: folderSchema,
    originalFilename: z.string().max(255).optional(),
  }),
  async (input, { context, audit }) => {
    const item = await registerUpload(
      { ...input, uploadedById: context.user.id },
      { config: requireCloudinary() },
    );
    await audit({
      action: "media.upload",
      entityType: "media",
      entityId: item.id,
      summary: `Uploaded ${item.originalFilename ?? item.storageKey}`,
      changes: { folder: item.folder, format: item.format, bytes: item.bytes },
    });
    return item;
  },
);

export const listMediaAction = adminAction(
  z.object({
    status: z.enum(["ACTIVE", "ARCHIVED"]).default("ACTIVE"),
    folder: z.string().max(120).nullish(),
    kind: z.enum(["IMAGE", "VIDEO"]).optional(),
    q: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).max(10_000).default(1),
    pageSize: z.number().int().min(1).max(100).default(48),
  }),
  async (query) => ({ ...(await listMedia(query)), folders: await listMediaFolders() }),
);

export const getMediaUsageAction = adminAction(z.object({ id: idSchema }), async ({ id }) => {
  const uses = await getMediaUsage(id);
  if (!uses) throw new DomainError("NOT_FOUND", "Media not found.");
  return uses;
});

export const updateMediaAction = adminAction(
  z.object({ id: idSchema, alt: altSchema.nullable().optional(), folder: folderSchema.optional() }),
  async ({ id, ...changes }, { audit }) => {
    const { before, item } = await updateMedia(id, changes);
    await audit({
      action: "media.update",
      entityType: "media",
      entityId: id,
      summary: `Updated ${item.originalFilename ?? item.storageKey}`,
      changes: { before, after: { alt: item.alt, folder: item.folder } },
    });
    return item;
  },
);

export const archiveMediaAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const item = await setMediaStatus(id, "ARCHIVED");
    await audit({
      action: "media.archive",
      entityType: "media",
      entityId: id,
      summary: `Archived ${item.originalFilename ?? item.storageKey}`,
    });
    return item;
  },
);

export const restoreMediaAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const item = await setMediaStatus(id, "ACTIVE");
    await audit({
      action: "media.restore",
      entityType: "media",
      entityId: id,
      summary: `Restored ${item.originalFilename ?? item.storageKey}`,
    });
    return item;
  },
);

/** Deletes an unused file. Used files are refused (archive them instead). */
export const deleteMediaAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const { item, storageCleanup } = await deleteMedia(id, { config: getCloudinaryConfig() });
    await audit({
      action: "media.delete",
      entityType: "media",
      entityId: id,
      summary: `Deleted ${item.originalFilename ?? item.storageKey}`,
      changes: { provider: item.provider, storageKey: item.storageKey, storageCleanup },
    });
    return { id, storageCleanup };
  },
);

/** Saves a product's ordered gallery (images, type, colourway, alt text). */
export const setProductImagesAction = adminAction(
  z.object({
    productId: idSchema,
    images: z
      .array(
        z.object({
          mediaAssetId: idSchema,
          type: z.enum(["FRONT", "BACK", "DETAIL", "LIFESTYLE"]),
          color: z.string().trim().max(60).nullable(),
          alt: altSchema.min(1, "Every image needs alt text."),
        }),
      )
      .max(30, "Up to 30 images per product."),
  }),
  async ({ productId, images }, { audit }) => {
    const result = await setProductImages(productId, images);
    await audit({
      action: "product.images_update",
      entityType: "product",
      entityId: productId,
      summary: `Updated gallery (${result.after} image${result.after === 1 ? "" : "s"})`,
      changes: {
        before: result.before,
        after: result.after,
        order: images.map((image) => image.mediaAssetId),
      },
    });
    updateTag(CACHE_TAGS.products);
    updateTag(productTag(result.slug));
    return { count: result.after };
  },
);
