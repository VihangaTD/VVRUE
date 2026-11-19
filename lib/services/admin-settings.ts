import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/services/errors";
import { mediaListSelect, toMediaItem, type MediaItem } from "@/lib/services/media";
import { getSettings, setSetting } from "@/lib/services/settings";
import { settingSchemas, type SettingKey, type SettingValue } from "@/lib/validations/settings";

/** Settings the admin edits (checkout timing stays at its defaults for now). */
export const EDITABLE_SETTINGS = [
  "store",
  "seo",
  "shipping",
  "tax",
  "payments",
  "inventory",
  "reviews",
  "newsletter",
] as const satisfies readonly SettingKey[];
export type EditableSettingKey = (typeof EDITABLE_SETTINGS)[number];

/**
 * Which payment env vars are present. Only names and booleans: secret values
 * never leave the server and are never stored in settings.
 */
export function paymentKeyStatus() {
  const check = (vars: Record<string, string | undefined>) => {
    const missing = Object.entries(vars)
      .filter(([, value]) => !value)
      .map(([name]) => name);
    return { configured: missing.length === 0, missing };
  };
  return {
    STRIPE: check({
      STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY,
      STRIPE_PUBLISHABLE_KEY: env.STRIPE_PUBLISHABLE_KEY,
      STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET,
    }),
    PAYPAL: check({
      PAYPAL_CLIENT_ID: env.PAYPAL_CLIENT_ID,
      PAYPAL_CLIENT_SECRET: env.PAYPAL_CLIENT_SECRET,
      PAYPAL_WEBHOOK_ID: env.PAYPAL_WEBHOOK_ID,
    }),
  };
}

export type PaymentKeyStatus = ReturnType<typeof paymentKeyStatus>;

export async function getSettingsForAdmin(db: DbClient = prisma) {
  const values = await getSettings(EDITABLE_SETTINGS, db);
  const mediaIds = [
    values.store.logoMediaId,
    values.store.faviconMediaId,
    values.seo.ogImageMediaId,
  ].filter((id): id is string => Boolean(id));
  const [media, productCount, pendingOrders] = await Promise.all([
    db.mediaAsset.findMany({ where: { id: { in: mediaIds } }, select: mediaListSelect }),
    db.product.count(),
    db.order.count({ where: { status: "PENDING", paymentStatus: "UNPAID" } }),
  ]);
  const mediaById: Record<string, MediaItem> = Object.fromEntries(
    media.map((row) => [row.id, toMediaItem(row)]),
  );
  return {
    values,
    media: mediaById,
    paymentKeys: paymentKeyStatus(),
    currency: { current: values.shipping.currency, productCount, pendingOrders },
  };
}

async function assertImage(db: DbClient, id: string | null, field: string) {
  if (!id) return;
  const row = await db.mediaAsset.findUnique({
    where: { id },
    select: { resourceType: true, status: true },
  });
  if (!row || row.resourceType !== "IMAGE" || row.status !== "ACTIVE") {
    throw new DomainError("VALIDATION", "Choose an active image from the media library", {
      field,
    });
  }
}

function assertShipping(shipping: SettingValue<"shipping">) {
  const codes = shipping.methods.map((method) => method.code);
  const duplicate = codes.findIndex((code, index) => codes.indexOf(code) !== index);
  if (duplicate >= 0) {
    throw new DomainError("VALIDATION", "Each shipping method needs its own code", {
      field: `methods.${duplicate}.code`,
    });
  }
  if (!codes.includes(shipping.freeShippingMethodCode)) {
    throw new DomainError("VALIDATION", "Choose one of your shipping methods", {
      field: "freeShippingMethodCode",
    });
  }
  shipping.methods.forEach((method, index) => {
    const outside = (method.countries ?? []).filter(
      (country) => !shipping.allowedCountries.includes(country),
    );
    if (outside.length) {
      throw new DomainError("VALIDATION", `${outside.join(", ")} isn't a shipping country`, {
        field: `methods.${index}.countries`,
      });
    }
    if (method.maxDays < method.minDays) {
      throw new DomainError("VALIDATION", "Max days must be at least the min days", {
        field: `methods.${index}.maxDays`,
      });
    }
  });
  const unserved = shipping.allowedCountries.filter(
    (country) =>
      !shipping.methods.some((method) => !method.countries || method.countries.includes(country)),
  );
  if (unserved.length) {
    throw new DomainError("VALIDATION", `No shipping method serves ${unserved.join(", ")}`, {
      field: "allowedCountries",
    });
  }
}

/** Cross-field rules a single schema can't express. */
async function assertConsistent(key: EditableSettingKey, value: unknown, db: DbClient) {
  switch (key) {
    case "store": {
      const store = value as SettingValue<"store">;
      await assertImage(db, store.logoMediaId, "logoMediaId");
      await assertImage(db, store.faviconMediaId, "faviconMediaId");
      return;
    }
    case "seo":
      return assertImage(db, (value as SettingValue<"seo">).ogImageMediaId, "ogImageMediaId");
    case "shipping":
      return assertShipping(value as SettingValue<"shipping">);
    case "tax": {
      const seen = new Set<string>();
      (value as SettingValue<"tax">).rates.forEach((rate, index) => {
        const id = `${rate.country}|${rate.region ?? ""}`;
        if (seen.has(id)) {
          throw new DomainError("VALIDATION", "That destination is listed twice", {
            field: `rates.${index}.region`,
          });
        }
        seen.add(id);
      });
      return;
    }
    case "payments": {
      const providers = (value as SettingValue<"payments">).providers;
      if (new Set(providers).size !== providers.length) {
        throw new DomainError("VALIDATION", "List each provider once", { field: "providers" });
      }
      return;
    }
    default:
      return;
  }
}

/** Top-level fields that differ, for the audit log. */
function changedFields(before: unknown, after: unknown) {
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  return Object.keys({ ...a, ...b }).filter(
    (field) => JSON.stringify(a[field]) !== JSON.stringify(b[field]),
  );
}

/**
 * Validates and saves one settings section. The currency can't change here
 * (see `changeStoreCurrency`), because product prices are stored in it.
 */
export async function saveSettingsSection<K extends EditableSettingKey>(
  key: K,
  rawValue: unknown,
  adminUserId: string | null,
  db: DbClient = prisma,
) {
  const value = settingSchemas[key].parse(rawValue) as SettingValue<K>;
  const before = (await getSettings([key] as const, db))[key];
  if (key === "shipping") {
    const current = (before as SettingValue<"shipping">).currency;
    if ((value as SettingValue<"shipping">).currency !== current) {
      throw new DomainError("VALIDATION", "Change the currency under General", {
        field: "currency",
      });
    }
  }
  await assertConsistent(key, value, db);
  await setSetting(key, value, { adminUserId: adminUserId ?? undefined }, db);
  return { value, changed: changedFields(before, value) };
}

/**
 * Switches the store currency. Prices are stored as numbers and are not
 * converted (38.00 USD becomes 38.00 EUR), so the admin confirms explicitly.
 * Refused while unpaid checkouts exist, because they were priced in the old currency.
 */
export async function changeStoreCurrency(
  currency: string,
  adminUserId: string | null,
  db: typeof prisma = prisma,
) {
  return db.$transaction(async (tx) => {
    const { shipping } = await getSettings(["shipping"] as const, tx);
    if (shipping.currency === currency) {
      throw new DomainError("VALIDATION", "That's already the store currency", {
        field: "currency",
      });
    }
    const pending = await tx.order.count({
      where: { status: "PENDING", paymentStatus: "UNPAID" },
    });
    if (pending > 0) {
      throw new DomainError(
        "CONFLICT",
        `${pending} checkout${pending === 1 ? " is" : "s are"} waiting for payment in ${shipping.currency}. Try again once they're paid or expired.`,
      );
    }
    await setSetting(
      "shipping",
      { ...shipping, currency },
      { adminUserId: adminUserId ?? undefined },
      tx,
    );
    const products = await tx.product.updateMany({ data: { currency } });
    await tx.cart.updateMany({ where: { status: "ACTIVE" }, data: { currency } });
    await tx.discount.updateMany({ where: { type: "FIXED_AMOUNT" }, data: { currency } });
    return { from: shipping.currency, to: currency, products: products.count };
  });
}

/** Sets every variant's low-stock alert to the store default. */
export async function applyDefaultThreshold(db: DbClient = prisma) {
  const { inventory } = await getSettings(["inventory"] as const, db);
  const result = await db.productVariant.updateMany({
    data: { lowStockThreshold: inventory.defaultLowStockThreshold },
  });
  return { threshold: inventory.defaultLowStockThreshold, variants: result.count };
}
