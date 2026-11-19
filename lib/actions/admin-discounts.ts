"use server";

import { z } from "zod";

import { refreshCatalog } from "@/lib/admin/storefront-cache";
import { adminAction } from "@/lib/auth/admin-action";
import {
  deleteCampaign,
  deleteDiscountCode,
  saveCampaign,
  saveDiscountCode,
  searchPickerProducts,
  setCampaignActive,
  setDiscountActive,
} from "@/lib/services/admin-promotions";
import { getSetting } from "@/lib/services/settings";
import { idSchema, searchQuerySchema } from "@/lib/validations/common";
import { campaignInputSchema, discountCodeInputSchema } from "@/lib/validations/discounts";

/** Promotions change what customers pay, so only owners and admins manage them. */
const MANAGERS = { roles: ["OWNER", "ADMIN"] } as const;

function describeValue(data: { type: string; percent: number | null; amount: number | null }) {
  if (data.type === "PERCENTAGE") return `${data.percent}% off`;
  if (data.type === "FIXED_AMOUNT") return `${((data.amount ?? 0) / 100).toFixed(2)} off`;
  return "free shipping";
}

export const saveDiscountCodeAction = adminAction(
  z.object({ id: idSchema.nullable(), data: discountCodeInputSchema }),
  async ({ id, data }, { audit }) => {
    const { currency } = await getSetting("shipping");
    const saved = await saveDiscountCode({ id, data, currency });
    await audit({
      action: id ? "discount.update" : "discount.create",
      entityType: "discount",
      entityId: saved.id,
      summary: `${id ? "Updated" : "Created"} code ${saved.code} (${describeValue(data)})`,
      changes: {
        appliesTo: data.appliesTo,
        isActive: data.isActive,
        usageLimit: data.usageLimit,
        minimumSubtotal: data.minimumSubtotal,
        maxDiscountAmount: data.maxDiscountAmount,
        firstOrderOnly: data.firstOrderOnly,
        excludeSaleItems: data.excludeSaleItems,
        startsAt: data.startsAt,
        endsAt: data.endsAt,
      },
    });
    return saved;
  },
  MANAGERS,
);

export const setDiscountActiveAction = adminAction(
  z.object({ id: idSchema, isActive: z.boolean() }),
  async ({ id, isActive }, { audit }) => {
    const discount = await setDiscountActive(id, isActive);
    await audit({
      action: isActive ? "discount.enable" : "discount.disable",
      entityType: "discount",
      entityId: id,
      summary: `${isActive ? "Enabled" : "Disabled"} code ${discount.code}`,
    });
    return discount;
  },
  MANAGERS,
);

export const deleteDiscountCodeAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const discount = await deleteDiscountCode(id);
    await audit({
      action: "discount.delete",
      entityType: "discount",
      entityId: id,
      summary: `Deleted code ${discount.code}`,
    });
    return discount;
  },
  MANAGERS,
);

export const saveCampaignAction = adminAction(
  z.object({ id: idSchema.nullable(), data: campaignInputSchema }),
  async ({ id, data }, { audit }) => {
    const saved = await saveCampaign({ id, data });
    await audit({
      action: id ? "promotion.update" : "promotion.create",
      entityType: "promotion",
      entityId: saved.id,
      summary: `${id ? "Updated" : "Created"} sale ${saved.name} (${describeValue(data)}, ${saved.productCount} products)`,
      changes: {
        appliesTo: data.appliesTo,
        priority: data.priority,
        isActive: data.isActive,
        startsAt: data.startsAt,
        endsAt: data.endsAt,
      },
    });
    // Sale prices show on cards, product pages, and listings.
    refreshCatalog();
    return saved;
  },
  MANAGERS,
);

export const setCampaignActiveAction = adminAction(
  z.object({ id: idSchema, isActive: z.boolean() }),
  async ({ id, isActive }, { audit }) => {
    const campaign = await setCampaignActive(id, isActive);
    await audit({
      action: isActive ? "promotion.enable" : "promotion.disable",
      entityType: "promotion",
      entityId: id,
      summary: `${isActive ? "Enabled" : "Disabled"} sale ${campaign.name}`,
    });
    refreshCatalog();
    return campaign;
  },
  MANAGERS,
);

export const deleteCampaignAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const campaign = await deleteCampaign(id);
    await audit({
      action: "promotion.delete",
      entityType: "promotion",
      entityId: id,
      summary: `Deleted sale ${campaign.name}`,
    });
    refreshCatalog();
    return campaign;
  },
  MANAGERS,
);

/** Product search for pickers (discounts and homepage sections). Read-only. */
export const searchPickerProductsAction = adminAction(
  z.object({ q: searchQuerySchema }),
  async ({ q }) => searchPickerProducts(q),
);
