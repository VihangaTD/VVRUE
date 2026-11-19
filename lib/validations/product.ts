import { z } from "zod";

import { idSchema, moneyInputSchema, slugSchema } from "@/lib/validations/common";

/**
 * Product editor schema, shared by the form (UX validation) and the Server
 * Action (authoritative). Money is entered in major units ("38" or "38.00")
 * and converted to integer minor units here.
 */

const money = moneyInputSchema;

const optionalMoney = z
  .union([z.literal(""), money])
  .transform((value) => (value === "" ? null : value));

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .transform((value) => (value === "" ? null : value));

const wholeNumber = (min: number, max: number, label: string) =>
  z
    .number({ error: `${label} must be a whole number` })
    .int(`${label} must be a whole number`)
    .min(min, `${label} can't be below ${min}`)
    .max(max, `${label} can't be above ${max}`);

export const SKU_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,47}$/;

export const variantInputSchema = z
  .object({
    /** Present for existing variants; omitted for new rows. */
    id: idSchema.optional(),
    color: z.string().trim().min(1, "Colour is required").max(40),
    colorHex: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #181817")
      .transform((value) => value.toLowerCase())
      .nullable(),
    size: z
      .string()
      .trim()
      .min(1, "Size is required")
      .max(12)
      .transform((value) => value.toUpperCase()),
    sku: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .pipe(
        z.string().regex(SKU_PATTERN, "Use 2–48 letters, numbers, dots, dashes, or underscores"),
      ),
    price: optionalMoney,
    compareAtPrice: optionalMoney,
    /** Units on hand. Changes are written to the inventory ledger. */
    stock: wholeNumber(0, 100_000, "Stock"),
    lowStockThreshold: wholeNumber(0, 10_000, "Threshold"),
    isActive: z.boolean(),
  })
  .superRefine((variant, context) => {
    if (
      variant.compareAtPrice !== null &&
      variant.price !== null &&
      variant.compareAtPrice <= variant.price
    ) {
      context.addIssue({
        code: "custom",
        path: ["compareAtPrice"],
        message: "Compare-at must be higher than the price",
      });
    }
  });

export const productImageInputSchema = z.object({
  mediaAssetId: idSchema,
  type: z.enum(["FRONT", "BACK", "DETAIL", "LIFESTYLE"]),
  color: z.string().trim().max(40).nullable(),
  alt: z.string().trim().min(1, "Every image needs alt text").max(250),
});

export const PRODUCT_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export const FIT_TYPES = ["OVERSIZED", "BOXY", "RELAXED", "REGULAR", "SLIM", "CROPPED"] as const;

export const productInputSchema = z
  .object({
    name: z.string().trim().min(2, "Name is required").max(120),
    slug: slugSchema,
    shortDescription: z.string().trim().min(1, "Add a short description").max(300),
    description: z.string().trim().min(1, "Add a description").max(5000),
    categoryId: idSchema,
    collectionIds: z.array(idSchema).max(20),
    tags: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .min(1)
          .max(30)
          .regex(/^[a-z0-9][a-z0-9 -]*$/, "Tags use letters, numbers, spaces, and dashes"),
      )
      .max(20, "Up to 20 tags")
      .transform((tags) => [...new Set(tags)]),
    basePrice: money,
    compareAtPrice: optionalMoney,
    /** Scheduled sale: a sale price active between the two times (ISO, UTC). */
    sale: z
      .object({
        price: money,
        startsAt: z.iso.datetime({ offset: true, error: "Choose when the sale starts" }),
        endsAt: z
          .union([z.literal(""), z.iso.datetime({ offset: true })])
          .transform((value) => (value === "" ? null : value)),
      })
      .nullable(),
    fit: z.enum(FIT_TYPES),
    material: optionalText(120),
    fabricWeightGsm: z
      .number()
      .int()
      .min(50, "Weight looks too low")
      .max(1000, "Weight looks too high")
      .nullable(),
    careInstructions: optionalText(1000),
    washFinish: optionalText(120),
    sizeGuideId: idSchema.nullable(),
    seoTitle: optionalText(70),
    seoDescription: optionalText(170),
    isFeatured: z.boolean(),
    isNewArrival: z.boolean(),
    isBestSeller: z.boolean(),
    status: z.enum(PRODUCT_STATUSES),
    variants: z.array(variantInputSchema).min(1, "Add at least one variant").max(200),
    images: z.array(productImageInputSchema).max(30),
  })
  .superRefine((product, context) => {
    if (product.compareAtPrice !== null && product.compareAtPrice <= product.basePrice) {
      context.addIssue({
        code: "custom",
        path: ["compareAtPrice"],
        message: "Compare-at must be higher than the base price",
      });
    }
    if (product.sale) {
      if (product.sale.price >= product.basePrice) {
        context.addIssue({
          code: "custom",
          path: ["sale", "price"],
          message: "Sale price must be below the base price",
        });
      }
      if (product.sale.endsAt && new Date(product.sale.endsAt) <= new Date(product.sale.startsAt)) {
        context.addIssue({
          code: "custom",
          path: ["sale", "endsAt"],
          message: "The sale must end after it starts",
        });
      }
    }
    const combos = new Map<string, number>();
    const skus = new Map<string, number>();
    product.variants.forEach((variant, index) => {
      const combo = `${variant.color.toLowerCase()}|${variant.size}`;
      if (combos.has(combo)) {
        context.addIssue({
          code: "custom",
          path: ["variants", index, "size"],
          message: `${variant.color} / ${variant.size} is listed twice`,
        });
      }
      combos.set(combo, index);
      if (skus.has(variant.sku)) {
        context.addIssue({
          code: "custom",
          path: ["variants", index, "sku"],
          message: "SKU is used by another variant",
        });
      }
      skus.set(variant.sku, index);
    });
    if (product.status === "PUBLISHED" && !product.variants.some((variant) => variant.isActive)) {
      context.addIssue({
        code: "custom",
        path: ["status"],
        message: "A published product needs at least one active variant",
      });
    }
    const colors = new Set(product.variants.map((variant) => variant.color.toLowerCase()));
    const imageIds = new Set<string>();
    product.images.forEach((image, index) => {
      if (image.color && !colors.has(image.color.toLowerCase())) {
        context.addIssue({
          code: "custom",
          path: ["images", index, "color"],
          message: "That colour has no variants",
        });
      }
      if (imageIds.has(image.mediaAssetId)) {
        context.addIssue({
          code: "custom",
          path: ["images", index, "mediaAssetId"],
          message: "Image added twice",
        });
      }
      imageIds.add(image.mediaAssetId);
    });
  });

export type ProductInput = z.input<typeof productInputSchema>;
export type ProductData = z.output<typeof productInputSchema>;
export type VariantInput = z.input<typeof variantInputSchema>;

export const collectionInputSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(80),
  slug: slugSchema,
  description: optionalText(1000),
  heroImageId: idSchema.nullable(),
  isActive: z.boolean(),
  isFeatured: z.boolean(),
  seoTitle: optionalText(70),
  seoDescription: optionalText(170),
});

export type CollectionInput = z.input<typeof collectionInputSchema>;

export const ADJUSTMENT_REASONS = ["RESTOCK", "RETURN", "DAMAGE", "CORRECTION"] as const;

export const stockAdjustmentSchema = z
  .object({
    variantId: idSchema,
    mode: z.enum(["add", "remove", "set"]),
    quantity: wholeNumber(0, 100_000, "Quantity"),
    reason: z.enum(ADJUSTMENT_REASONS),
    note: z.string().trim().max(300).optional(),
  })
  .superRefine((input, context) => {
    if (input.mode !== "set" && input.quantity === 0) {
      context.addIssue({ code: "custom", path: ["quantity"], message: "Enter a quantity above 0" });
    }
    if ((input.reason === "DAMAGE" || input.reason === "CORRECTION") && !input.note) {
      context.addIssue({
        code: "custom",
        path: ["note"],
        message: "Add a note explaining this change",
      });
    }
  });

export type StockAdjustmentInput = z.input<typeof stockAdjustmentSchema>;

/** Starting values for a new product (kept out of the client editor module so server pages can use it). */
export const EMPTY_PRODUCT: ProductInput = {
  name: "",
  slug: "",
  shortDescription: "",
  description: "",
  categoryId: "",
  collectionIds: [],
  tags: [],
  basePrice: "",
  compareAtPrice: "",
  sale: null,
  fit: "OVERSIZED",
  material: "",
  fabricWeightGsm: null,
  careInstructions: "",
  washFinish: "",
  sizeGuideId: null,
  seoTitle: "",
  seoDescription: "",
  isFeatured: false,
  isNewArrival: true,
  isBestSeller: false,
  status: "DRAFT",
  variants: [],
  images: [],
};
