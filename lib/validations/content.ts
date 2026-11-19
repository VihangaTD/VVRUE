import { z } from "zod";

import { BRAND } from "@/lib/brand";
import type { HomepageSectionType } from "@/lib/generated/prisma/enums";

/** SizeGuide.measurements */
export const sizeGuideMeasurementsSchema = z
  .object({
    /** Column headings, e.g. ["Chest", "Length", "Sleeve"]. */
    columns: z.array(z.string().min(1)).min(1).max(8),
    rows: z
      .array(
        z.object({
          size: z.string().min(1),
          values: z.array(z.number().nonnegative()),
        }),
      )
      .min(1),
  })
  .refine((guide) => guide.rows.every((row) => row.values.length === guide.columns.length), {
    error: "Every row needs one value per column",
  });

export type SizeGuideMeasurements = z.infer<typeof sizeGuideMeasurementsSchema>;

const linkSchema = z.object({
  label: z.string().trim().min(1).max(40),
  href: z.string().trim().min(1).max(300),
});

export const PRODUCT_SOURCES = [
  "manual",
  "newest",
  "new-arrivals",
  "featured",
  "best-sellers",
  "sale",
  "collection",
] as const;
export type ProductSource = (typeof PRODUCT_SOURCES)[number];

const productSectionSchema = z.object({
  source: z.enum(PRODUCT_SOURCES),
  limit: z.number().int().min(1).max(24).default(8),
  /** `rail` scrolls horizontally on small screens; `grid` always wraps. */
  layout: z.enum(["grid", "rail"]).default("rail"),
  /** best-sellers only: sales window and what fills the list when sales are thin. */
  windowDays: z.number().int().min(1).max(365).default(90),
  fallback: z.enum(["flagged", "featured", "newest", "none"]).default("flagged"),
  /** collection source only. */
  collectionSlug: z.string().optional(),
  /** manual source only: hand-picked products, in display order. */
  productIds: z.array(z.string().min(1).max(64)).max(24).default([]),
});

/** HomepageSection.settings, keyed by section type. */
export const homepageSectionSettingsSchemas = {
  HERO: z.object({
    align: z.enum(["left", "center"]).default("left"),
    theme: z.enum(["light", "dark"]).default("dark"),
    /** 0–80 % darkening over the media so text stays legible. */
    overlay: z.number().int().min(0).max(80).default(35),
    /** Small label above the title, e.g. "Archive Drop 01 — out now". */
    eyebrow: z.string().trim().max(60).optional(),
    /** Both fields left blank in the editor means "no second button". */
    secondaryCta: z.preprocess(
      (value) =>
        value && typeof value === "object" && !Object.values(value).some(Boolean)
          ? undefined
          : value,
      linkSchema.optional(),
    ),
  }),
  MARQUEE: z.object({
    items: z.array(z.string().min(1)).min(1).max(12),
    speedSeconds: z.number().int().min(10).max(120).default(40),
    /** Two rows scroll in opposite directions. */
    rows: z.union([z.literal(1), z.literal(2)]).default(1),
  }),
  FEATURED_PRODUCTS: productSectionSchema,
  COLLECTION_SPOTLIGHT: z.object({
    limit: z.number().int().min(0).max(8).default(4),
    theme: z.enum(["light", "dark"]).default("dark"),
  }),
  CATEGORY_GRID: z.object({ categorySlugs: z.array(z.string()).min(1).max(6) }),
  EDITORIAL: z.object({
    layout: z.enum(["image-left", "image-right", "full-bleed", "statement"]).default("image-left"),
    theme: z.enum(["light", "dark"]).default("light"),
    /** Short principles listed under a statement (e.g. fabric / finish / fit). */
    points: z
      .array(z.object({ title: z.string().min(1).max(60), body: z.string().min(1).max(280) }))
      .max(4)
      .default([]),
  }),
  BANNER: z.object({ theme: z.enum(["light", "dark", "rust"]).default("rust") }),
  NEWSLETTER: z.object({
    source: z.string().default("homepage"),
    /** Small labels above the form (left and right). */
    eyebrow: z.string().trim().max(60).default(`${BRAND.name} dispatch · issue no. 01`),
    badge: z.string().trim().max(30).default("Members first"),
    buttonLabel: z.string().trim().min(1).max(24).default("Join"),
    finePrint: z
      .string()
      .trim()
      .max(140)
      .default("Double opt-in. Unsubscribe in one click, any time."),
  }),
  REVIEWS: z.object({
    limit: z.number().int().min(1).max(12).default(6),
    /** Lowest star rating to display. Defaults to 1 so the selection isn't cherry-picked. */
    minRating: z.number().int().min(1).max(5).default(1),
  }),
  /** Hand-picked collections shown as tiles, in order. */
  COLLECTION_GRID: z.object({
    collectionIds: z.array(z.string().min(1).max(64)).min(1).max(6),
  }),
} as const satisfies Record<HomepageSectionType, z.ZodType>;

export type HomepageSectionSettings<T extends HomepageSectionType> = z.infer<
  (typeof homepageSectionSettingsSchemas)[T]
>;
