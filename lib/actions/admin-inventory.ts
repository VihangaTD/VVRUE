"use server";

import { z } from "zod";

import { refreshCatalog } from "@/lib/admin/storefront-cache";
import { adminAction } from "@/lib/auth/admin-action";
import { prisma } from "@/lib/db/prisma";
import {
  adjustInventory,
  applyInventoryImport,
  IMPORT_LIMITS,
  listAdjustments,
  previewInventoryImport,
  updateLowStockThreshold,
} from "@/lib/services/admin-inventory";
import { idSchema } from "@/lib/validations/common";
import { stockAdjustmentSchema } from "@/lib/validations/product";

async function productSlugsForVariants(variantIds: string[]) {
  const rows = await prisma.productVariant.findMany({
    where: { id: { in: variantIds } },
    select: { product: { select: { slug: true } } },
  });
  return rows.map((row) => row.product.slug);
}

/** Adds, removes, or sets on-hand stock with a reason; written to the ledger. */
export const adjustStockAction = adminAction(
  stockAdjustmentSchema,
  async (input, { context, audit }) => {
    const result = await adjustInventory({ ...input, adminUserId: context.user.id });
    await audit({
      action: "inventory.adjust",
      entityType: "variant",
      entityId: input.variantId,
      summary: `${result.sku}: ${result.before} → ${result.after} (${input.reason.toLowerCase()})`,
      changes: { delta: result.delta, reason: input.reason, note: input.note ?? null },
    });
    refreshCatalog(await productSlugsForVariants([input.variantId]));
    return result;
  },
);

export const updateThresholdAction = adminAction(
  z.object({ variantId: idSchema, threshold: z.number().int().min(0).max(10_000) }),
  async ({ variantId, threshold }, { audit }) => {
    const result = await updateLowStockThreshold(variantId, threshold);
    await audit({
      action: "inventory.threshold",
      entityType: "variant",
      entityId: variantId,
      summary: `${result.sku}: low-stock threshold ${result.before} → ${result.after}`,
    });
    refreshCatalog(await productSlugsForVariants([variantId]));
    return result;
  },
);

export const listAdjustmentsAction = adminAction(
  z.object({
    variantId: idSchema.optional(),
    page: z.number().int().min(1).max(10_000).default(1),
  }),
  async ({ variantId, page }) => listAdjustments({ variantId, page, pageSize: 25 }),
);

const csvSchema = z.string().max(IMPORT_LIMITS.maxBytes, "File is larger than 1 MB.");

/** Validates an inventory CSV against current stock without changing anything. */
export const previewImportAction = adminAction(z.object({ csv: csvSchema }), async ({ csv }) =>
  previewInventoryImport(csv),
);

/** Applies a previewed CSV in one transaction (all rows or none). */
export const applyImportAction = adminAction(
  z.object({
    csv: csvSchema,
    reason: z.enum(["RESTOCK", "CORRECTION"]),
    note: z.string().trim().max(200).optional(),
  }),
  async ({ csv, reason, note }, { context, audit }) => {
    const result = await applyInventoryImport(csv, { reason, note, adminUserId: context.user.id });
    await audit({
      action: "inventory.import",
      entityType: "inventory",
      summary: `CSV import: ${result.applied} variant${result.applied === 1 ? "" : "s"} updated (+${result.unitsAdded} / −${result.unitsRemoved} units)`,
      changes: { ...result, reason, note: note ?? null },
    });
    refreshCatalog();
    return result;
  },
);
