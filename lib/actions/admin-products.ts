"use server";

import { z } from "zod";

import { refreshCatalog } from "@/lib/admin/storefront-cache";
import { adminAction } from "@/lib/auth/admin-action";
import {
  deleteProductPermanently,
  duplicateProduct,
  saveProduct,
  setProductsFlag,
  setProductsStatus,
} from "@/lib/services/admin-products";
import { idSchema } from "@/lib/validations/common";
import { PRODUCT_STATUSES, productInputSchema } from "@/lib/validations/product";

const idsSchema = z.array(idSchema).min(1, "Select at least one product").max(200);

/** Creates or updates a product with its variants, stock, images, collections, and sale. */
export const saveProductAction = adminAction(
  z.object({ id: idSchema.nullable(), data: productInputSchema }),
  async ({ id, data }, { context, audit }) => {
    const saved = await saveProduct({ id, data, adminUserId: context.user.id });
    await audit({
      action: saved.created ? "product.create" : "product.update",
      entityType: "product",
      entityId: saved.id,
      summary: `${saved.created ? "Created" : "Updated"} ${data.name}`,
      changes: {
        status: data.status,
        basePrice: data.basePrice,
        variants: data.variants.length,
        images: data.images.length,
        sale: data.sale
          ? { price: data.sale.price, startsAt: data.sale.startsAt, endsAt: data.sale.endsAt }
          : null,
        ...(saved.previousSlug ? { slug: { from: saved.previousSlug, to: saved.slug } } : {}),
      },
    });
    refreshCatalog([saved.slug, saved.previousSlug]);
    return saved;
  },
);

export const duplicateProductAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { context, audit }) => {
    const copy = await duplicateProduct(id, context.user.id);
    await audit({
      action: "product.duplicate",
      entityType: "product",
      entityId: copy.id,
      summary: `Duplicated product as ${copy.slug}`,
      changes: { sourceId: id },
    });
    return copy;
  },
);

/** Publish, unpublish (back to draft), archive, or restore one or many products. */
export const setProductStatusAction = adminAction(
  z.object({ ids: idsSchema, status: z.enum(PRODUCT_STATUSES) }),
  async ({ ids, status }, { audit }) => {
    const result = await setProductsStatus(ids, status);
    if (result.updated.length > 0) {
      await audit({
        action: `product.${status === "PUBLISHED" ? "publish" : status === "ARCHIVED" ? "archive" : "unpublish"}`,
        entityType: "product",
        entityId: result.updated.length === 1 ? (result.updated[0]?.id ?? null) : null,
        summary: `Set ${result.updated.length} product${result.updated.length === 1 ? "" : "s"} to ${status.toLowerCase()}`,
        changes: { ids: result.updated.map((row) => row.id), skipped: result.skipped },
      });
      refreshCatalog(result.updated.map((row) => row.slug));
    }
    return result;
  },
);

export const setProductFlagAction = adminAction(
  z.object({
    ids: idsSchema,
    flag: z.enum(["isFeatured", "isBestSeller", "isNewArrival"]),
    value: z.boolean(),
  }),
  async ({ ids, flag, value }, { audit }) => {
    const updated = await setProductsFlag(ids, flag, value);
    await audit({
      action: "product.flags",
      entityType: "product",
      summary: `${value ? "Set" : "Cleared"} ${flag} on ${updated.length} product${updated.length === 1 ? "" : "s"}`,
      changes: { ids: updated.map((row) => row.id), flag, value },
    });
    refreshCatalog(updated.map((row) => row.slug));
    return { count: updated.length };
  },
);

/** Permanent delete, only for products that never sold. Everything else is archived. */
export const deleteProductAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const deleted = await deleteProductPermanently(id);
    await audit({
      action: "product.delete",
      entityType: "product",
      entityId: id,
      summary: `Deleted ${deleted.name}`,
      changes: { slug: deleted.slug },
    });
    refreshCatalog([deleted.slug]);
    return { id };
  },
  { roles: ["OWNER", "ADMIN"] },
);
