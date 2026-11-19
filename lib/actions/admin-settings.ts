"use server";

import { updateTag } from "next/cache";
import { z } from "zod";

import { refreshCatalog } from "@/lib/admin/storefront-cache";
import { adminAction } from "@/lib/auth/admin-action";
import { CACHE_TAGS } from "@/lib/cache-tags";
import {
  applyDefaultThreshold,
  changeStoreCurrency,
  saveSettingsSection,
} from "@/lib/services/admin-settings";
import { settingSchemas, SUPPORTED_CURRENCIES } from "@/lib/validations/settings";

/** Store-wide configuration is limited to owners and admins. */
const MANAGERS = { roles: ["OWNER", "ADMIN"] } as const;

const LABELS = {
  store: "General",
  seo: "SEO",
  shipping: "Shipping",
  tax: "Tax",
  payments: "Payments",
  inventory: "Inventory",
  reviews: "Reviews",
  newsletter: "Newsletter",
} as const;

/** One section per call, validated with that section's schema. */
const sectionInputSchema = z.discriminatedUnion("key", [
  z.object({ key: z.literal("store"), value: settingSchemas.store }),
  z.object({ key: z.literal("seo"), value: settingSchemas.seo }),
  z.object({ key: z.literal("shipping"), value: settingSchemas.shipping }),
  z.object({ key: z.literal("tax"), value: settingSchemas.tax }),
  z.object({ key: z.literal("payments"), value: settingSchemas.payments }),
  z.object({ key: z.literal("inventory"), value: settingSchemas.inventory }),
  z.object({ key: z.literal("reviews"), value: settingSchemas.reviews }),
  z.object({ key: z.literal("newsletter"), value: settingSchemas.newsletter }),
]);

export const saveSettingsAction = adminAction(
  sectionInputSchema,
  async ({ key, value }, { context, audit }) => {
    const result = await saveSettingsSection(key, value, context.user.id);
    if (result.changed.length > 0) {
      await audit({
        action: "settings.update",
        entityType: "settings",
        entityId: key,
        summary: `Updated ${LABELS[key]} settings: ${result.changed.join(", ")}`,
        changes: { section: key, fields: result.changed },
      });
    }
    updateTag(CACHE_TAGS.settings);
    // Shipping thresholds and tax affect cart and checkout, which read settings live.
    return { changed: result.changed };
  },
  MANAGERS,
);

export const changeCurrencyAction = adminAction(
  z.object({
    currency: z.enum(SUPPORTED_CURRENCIES),
    confirm: z.literal(true, { error: "Confirm that prices won't be converted" }),
  }),
  async ({ currency }, { context, audit }) => {
    const result = await changeStoreCurrency(currency, context.user.id);
    await audit({
      action: "settings.currency_change",
      entityType: "settings",
      entityId: "shipping",
      summary: `Changed the store currency from ${result.from} to ${result.to} (${result.products} products relabelled, prices not converted)`,
      changes: result,
    });
    updateTag(CACHE_TAGS.settings);
    refreshCatalog();
    return result;
  },
  MANAGERS,
);

export const applyDefaultThresholdAction = adminAction(
  z.object({ confirm: z.literal(true) }),
  async (_input, { audit }) => {
    const result = await applyDefaultThreshold();
    await audit({
      action: "inventory.threshold_bulk",
      entityType: "inventory",
      summary: `Set the low-stock alert to ${result.threshold} on ${result.variants} variants`,
      changes: result,
    });
    return result;
  },
  MANAGERS,
);
