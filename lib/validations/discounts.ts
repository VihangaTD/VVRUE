import { z } from "zod";

import { idSchema, optionalMoneyInputSchema, slugSchema } from "@/lib/validations/common";

/**
 * Discount codes and automatic sales, as entered in the admin. Money is typed
 * in major units and stored as minor units; empty fields become null.
 */

export const DISCOUNT_TYPES = ["PERCENTAGE", "FIXED_AMOUNT", "FREE_SHIPPING"] as const;
export const DISCOUNT_SCOPES = ["ORDER", "PRODUCTS", "COLLECTIONS"] as const;
export const PROMOTION_TYPES = ["PERCENTAGE", "FIXED_AMOUNT"] as const;
export const PROMOTION_SCOPES = ["ALL", "PRODUCTS", "COLLECTIONS"] as const;

/** Product sales from the product editor use this slug prefix and priority. */
export const PRODUCT_SALE_PREFIX = "product-sale-";
export const PRODUCT_SALE_PRIORITY = 1000;

export const DISCOUNT_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;

const optionalDate = z
  .union([z.iso.datetime({ offset: true }), z.literal("")])
  .nullish()
  .transform((value) => value || null);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .nullish()
    .transform((value) => value || null);

const optionalCount = z
  .union([z.number().int().min(1, "Must be at least 1").max(1_000_000), z.nan(), z.null()])
  .optional()
  .transform((value) => (typeof value === "number" && !Number.isNaN(value) ? value : null));

const targets = {
  productIds: z.array(idSchema).max(200, "Up to 200 products").default([]),
  collectionIds: z.array(idSchema).max(50, "Up to 50 collections").default([]),
};

export const discountCodeInputSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(DISCOUNT_CODE_PATTERN, "3–32 letters, numbers, - or _ (e.g. WELCOME10)"),
    description: optionalText(200),
    type: z.enum(DISCOUNT_TYPES),
    /** PERCENTAGE only: whole percent. */
    percent: z
      .union([z.number().int().min(1, "1–100%").max(100, "1–100%"), z.nan(), z.null()])
      .optional()
      .transform((value) => (typeof value === "number" && !Number.isNaN(value) ? value : null)),
    /** FIXED_AMOUNT only. */
    amount: optionalMoneyInputSchema,
    appliesTo: z.enum(DISCOUNT_SCOPES),
    ...targets,
    excludeSaleItems: z.boolean(),
    minimumSubtotal: optionalMoneyInputSchema,
    maxDiscountAmount: optionalMoneyInputSchema,
    usageLimit: optionalCount,
    perCustomerLimit: optionalCount,
    firstOrderOnly: z.boolean(),
    startsAt: optionalDate,
    endsAt: optionalDate,
    isActive: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.type === "PERCENTAGE" && value.percent === null) {
      ctx.addIssue({ code: "custom", path: ["percent"], message: "Enter the percentage off" });
    }
    if (value.type === "FIXED_AMOUNT" && !value.amount) {
      ctx.addIssue({ code: "custom", path: ["amount"], message: "Enter the amount off" });
    }
    if (value.maxDiscountAmount !== null && value.type !== "PERCENTAGE") {
      ctx.addIssue({
        code: "custom",
        path: ["maxDiscountAmount"],
        message: "A maximum only applies to percentage codes",
      });
    }
    if (value.appliesTo === "PRODUCTS" && value.productIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["productIds"],
        message: "Choose at least one product",
      });
    }
    if (value.appliesTo === "COLLECTIONS" && value.collectionIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["collectionIds"],
        message: "Choose at least one collection",
      });
    }
    if (value.startsAt && value.endsAt && new Date(value.endsAt) <= new Date(value.startsAt)) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End must be after the start" });
    }
  });

export type DiscountCodeInput = z.input<typeof discountCodeInputSchema>;
export type DiscountCodeData = z.output<typeof discountCodeInputSchema>;

export const campaignInputSchema = z
  .object({
    name: z.string().trim().min(1, "Name the sale").max(80),
    slug: slugSchema.refine(
      (value) => !value.startsWith(PRODUCT_SALE_PREFIX),
      "That prefix is reserved for product sales",
    ),
    description: optionalText(300),
    type: z.enum(PROMOTION_TYPES),
    percent: z
      .union([z.number().int().min(1, "1–90%").max(90, "1–90%"), z.nan(), z.null()])
      .optional()
      .transform((value) => (typeof value === "number" && !Number.isNaN(value) ? value : null)),
    amount: optionalMoneyInputSchema,
    /** Higher wins when sales overlap. Product-editor sales use 1000. */
    priority: z.number().int().min(0).max(999),
    appliesTo: z.enum(PROMOTION_SCOPES),
    ...targets,
    startsAt: z.iso.datetime({ offset: true, error: "Choose a start date" }),
    endsAt: optionalDate,
    isActive: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.type === "PERCENTAGE" && value.percent === null) {
      ctx.addIssue({ code: "custom", path: ["percent"], message: "Enter the percentage off" });
    }
    if (value.type === "FIXED_AMOUNT" && !value.amount) {
      ctx.addIssue({ code: "custom", path: ["amount"], message: "Enter the amount off" });
    }
    if (value.appliesTo === "PRODUCTS" && value.productIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["productIds"],
        message: "Choose at least one product",
      });
    }
    if (value.appliesTo === "COLLECTIONS" && value.collectionIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["collectionIds"],
        message: "Choose at least one collection",
      });
    }
    if (value.endsAt && new Date(value.endsAt) <= new Date(value.startsAt)) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End must be after the start" });
    }
  });

export type CampaignInput = z.input<typeof campaignInputSchema>;
export type CampaignData = z.output<typeof campaignInputSchema>;

/** Lifecycle shown in lists; derived from dates, limits, and the enabled flag. */
export type PromotionState = "active" | "scheduled" | "expired" | "disabled" | "used-up";

export function promotionState(
  value: {
    isActive: boolean;
    startsAt: Date | null;
    endsAt: Date | null;
    usageLimit?: number | null;
    usageCount?: number;
  },
  now = new Date(),
): PromotionState {
  if (!value.isActive) return "disabled";
  if (value.endsAt && value.endsAt <= now) return "expired";
  if (value.startsAt && value.startsAt > now) return "scheduled";
  if (value.usageLimit && (value.usageCount ?? 0) >= value.usageLimit) return "used-up";
  return "active";
}

/** Stacking and exclusion rules, shown in the admin and enforced by lib/pricing. */
export const STACKING_RULES = [
  "Each item gets at most one automatic sale: the highest-priority sale that covers it, and the lowest price when priorities tie. Sales set in the product editor have priority 1000.",
  "One discount code per order.",
  "A code applies on top of automatic sale prices unless “Exclude items already on sale” is ticked; then reduced items neither count towards the code nor get it.",
  "Product and collection codes only reduce matching items. The minimum spend is checked against the whole bag after automatic sales.",
  "A maximum discount caps a percentage code’s total. Codes never reduce shipping or tax directly; free-shipping codes waive the standard method.",
  "First-order codes are checked against the checkout email when the order is placed: any earlier paid order with that email blocks the code.",
] as const;

/** Starting values for a new code (server pages pass these to the client form). */
export const EMPTY_DISCOUNT: DiscountCodeInput = {
  code: "",
  description: "",
  type: "PERCENTAGE",
  percent: 10,
  amount: "",
  appliesTo: "ORDER",
  productIds: [],
  collectionIds: [],
  excludeSaleItems: false,
  minimumSubtotal: "",
  maxDiscountAmount: "",
  usageLimit: null,
  perCustomerLimit: null,
  firstOrderOnly: false,
  startsAt: "",
  endsAt: "",
  isActive: true,
};

/** Starting values for a new automatic sale. */
export const emptyCampaign = (now = new Date()): CampaignInput => ({
  name: "",
  slug: "",
  description: "",
  type: "PERCENTAGE",
  percent: 20,
  amount: "",
  priority: 0,
  appliesTo: "COLLECTIONS",
  productIds: [],
  collectionIds: [],
  startsAt: now.toISOString(),
  endsAt: "",
  isActive: true,
});
