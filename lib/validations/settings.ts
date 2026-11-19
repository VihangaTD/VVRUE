import { z } from "zod";

import { BRAND } from "@/lib/brand";

import {
  currencyCodeSchema,
  emailSchema,
  idSchema,
  moneyAmountSchema,
} from "@/lib/validations/common";

/**
 * Schemas for every SiteSetting key. Values are JSON in the database and are
 * always parsed through these on read and write, so services get typed config.
 */

export const PAYMENT_METHODS = [
  "visa",
  "mastercard",
  "amex",
  "apple-pay",
  "google-pay",
  "paypal",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** ISO 3166-1 alpha-2, e.g. "US". */
export const countryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, "Use 2-letter country codes like US or GB");

export const shippingMethodSchema = z.object({
  code: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  description: z.string().optional(),
  /** Minor units. */
  price: moneyAmountSchema,
  minDays: z.number().int().nonnegative(),
  maxDays: z.number().int().nonnegative(),
  /** ISO country codes this method serves. Omit to offer it everywhere we ship. */
  countries: z.array(countryCodeSchema).min(1).optional(),
});

/** A destination-specific tax rate. A region match beats a country-wide match. */
export const taxRateSchema = z.object({
  country: countryCodeSchema,
  /** State/province code as entered at checkout (e.g. "NY"). Omit for the whole country. */
  region: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().toUpperCase().min(1).max(10).optional(),
  ),
  rateBps: z.number().int().min(0).max(10_000),
});

export const CHECKOUT_PAYMENT_PROVIDERS = ["STRIPE", "PAYPAL"] as const;

/** Store currencies the money inputs support (two decimal places). */
export const SUPPORTED_CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "AUD",
  "NZD",
  "CHF",
  "SEK",
  "NOK",
  "DKK",
  "SGD",
  "HKD",
] as const;

export const SOCIAL_PLATFORMS = [
  "instagram",
  "tiktok",
  "x",
  "youtube",
  "facebook",
  "pinterest",
  "threads",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_LABELS: Record<SocialPlatform, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  x: "X",
  youtube: "YouTube",
  facebook: "Facebook",
  pinterest: "Pinterest",
  threads: "Threads",
};

/** Public web address. Only http(s), so a stored link can never run script. */
export const webUrlSchema = z
  .string()
  .trim()
  .max(500, "Link is too long")
  .pipe(z.url({ protocol: /^https?$/, error: "Enter a full link starting with https://" }));

const DEFAULT_DESCRIPTION = BRAND.description;
const DEFAULT_TITLE_TEMPLATE = `%s | ${BRAND.name}`;
const DEFAULT_TITLE = `${BRAND.name} | Vintage Streetwear`;

export const settingSchemas = {
  store: z.object({
    name: z.string().trim().min(1, "Enter the store name").max(60),
    /** Shown in the footer copyright line. */
    legalName: z.string().trim().min(1, "Enter the legal name").max(80).default(BRAND.legalName),
    description: z.string().trim().max(300).default(DEFAULT_DESCRIPTION),
    /** Public contact address (contact page, emails' reply-to). */
    supportEmail: emailSchema,
    /** Private inbox for order and system notifications. Never shown on the storefront. */
    notificationEmail: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? null : value),
      emailSchema.nullable().default(null),
    ),
    socialLinks: z
      .array(z.object({ platform: z.enum(SOCIAL_PLATFORMS), url: webUrlSchema }))
      .max(SOCIAL_PLATFORMS.length)
      .refine(
        (links) => new Set(links.map((link) => link.platform)).size === links.length,
        "Each platform can be listed once",
      )
      .default([]),
    /** Media library images used for the header/footer logo and the favicon. */
    logoMediaId: idSchema.nullable().default(null),
    faviconMediaId: idSchema.nullable().default(null),
    /** When true the storefront shows a "demo store" notice. */
    demoMode: z.boolean().default(false),
    /** Payment methods shown in the footer; keep in sync with what checkout accepts. */
    acceptedPayments: z.array(z.enum(PAYMENT_METHODS)).default([...PAYMENT_METHODS]),
  }),
  shipping: z.object({
    currency: currencyCodeSchema,
    methods: z.array(shippingMethodSchema).min(1),
    /** Subtotal (after discounts, minor units) that unlocks free standard shipping. */
    freeShippingThreshold: moneyAmountSchema.nullable(),
    /** Code of the method made free by the threshold or a FREE_SHIPPING discount. */
    freeShippingMethodCode: z.string(),
    /** ISO 3166-1 alpha-2 codes accepted at checkout. */
    allowedCountries: z.array(countryCodeSchema).min(1, "Add at least one country"),
  }),
  tax: z.object({
    enabled: z.boolean(),
    /** Default rate in basis points: 825 = 8.25 %. Added on top of prices (tax-exclusive). */
    rateBps: z.number().int().min(0).max(10_000),
    label: z.string().min(1),
    applyToShipping: z.boolean(),
    /** Destination overrides, matched against the shipping address. */
    rates: z.array(taxRateSchema).default([]),
  }),
  checkout: z.object({
    /** How long unpaid orders hold stock before expiring. */
    reservationMinutes: z
      .number()
      .int()
      .min(5)
      .max(24 * 60),
    cartTtlDays: z.number().int().min(1).max(90),
    maxQuantityPerLine: z.number().int().min(1).max(100),
  }),
  payments: z.object({
    /** Providers offered at checkout, in display order. Keys live in env vars, never here. */
    providers: z.array(z.enum(CHECKOUT_PAYMENT_PROVIDERS)).min(1),
  }),
  seo: z.object({
    /** Page titles: "%s" is replaced by the page's own title. */
    titleTemplate: z
      .string()
      .trim()
      .min(2)
      .max(60)
      .refine((value) => value.includes("%s"), "Include %s where the page title goes")
      .default(DEFAULT_TITLE_TEMPLATE),
    /** Title for the homepage and pages without their own. */
    defaultTitle: z.string().trim().min(1).max(70).default(DEFAULT_TITLE),
    defaultDescription: z
      .string()
      .trim()
      .min(1)
      .max(170)
      .default(DEFAULT_DESCRIPTION.slice(0, 170)),
    /** Social sharing image for pages without their own. */
    ogImageMediaId: idSchema.nullable().default(null),
    keywords: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  }),
  inventory: z.object({
    /** Low-stock alert level given to new variants. */
    defaultLowStockThreshold: z.number().int().min(0).max(10_000).default(3),
  }),
  reviews: z.object({
    /** Show the review form and accept new reviews. */
    acceptReviews: z.boolean().default(true),
    /** Publish verified-purchase reviews without waiting for moderation. */
    autoPublishVerified: z.boolean().default(false),
    /** Show approved reviews and ratings on product pages. */
    showOnProductPages: z.boolean().default(true),
    /** Email customers a review invitation after their order is delivered. */
    sendInvitations: z.boolean().default(true),
    /** Days after delivery before the invitation goes out. */
    invitationDelayDays: z.number().int().min(0).max(60).default(7),
    /** How long a review link stays valid after it's emailed. */
    invitationExpiryDays: z.number().int().min(7).max(365).default(60),
  }),
  newsletter: z.object({
    /** Ask subscribers to confirm by email before they're added (recommended; required in many countries). */
    doubleOptIn: z.boolean().default(true),
  }),
} as const;

export type SettingKey = keyof typeof settingSchemas;
export type SettingValue<K extends SettingKey> = z.infer<(typeof settingSchemas)[K]>;

/** Safe fallbacks used when a setting row has not been created yet. */
export const settingDefaults: { [K in SettingKey]: SettingValue<K> } = {
  store: {
    name: BRAND.name,
    legalName: BRAND.legalName,
    description: DEFAULT_DESCRIPTION,
    supportEmail: "support@example.com",
    notificationEmail: null,
    socialLinks: [],
    logoMediaId: null,
    faviconMediaId: null,
    demoMode: false,
    acceptedPayments: [...PAYMENT_METHODS],
  },
  shipping: {
    currency: "USD",
    methods: [
      { code: "standard", name: "Standard", price: 800, minDays: 3, maxDays: 7 },
      { code: "express", name: "Express", price: 2000, minDays: 1, maxDays: 3 },
    ],
    freeShippingThreshold: 15_000,
    freeShippingMethodCode: "standard",
    allowedCountries: ["US"],
  },
  tax: { enabled: false, rateBps: 0, label: "Tax", applyToShipping: false, rates: [] },
  checkout: { reservationMinutes: 30, cartTtlDays: 30, maxQuantityPerLine: 10 },
  payments: { providers: ["STRIPE", "PAYPAL"] },
  seo: {
    titleTemplate: DEFAULT_TITLE_TEMPLATE,
    defaultTitle: DEFAULT_TITLE,
    defaultDescription: DEFAULT_DESCRIPTION.slice(0, 170),
    ogImageMediaId: null,
    keywords: [],
  },
  inventory: { defaultLowStockThreshold: 3 },
  reviews: {
    acceptReviews: true,
    autoPublishVerified: false,
    showOnProductPages: true,
    sendInvitations: true,
    invitationDelayDays: 7,
    invitationExpiryDays: 60,
  },
  newsletter: { doubleOptIn: true },
};

export function isSettingKey(value: string): value is SettingKey {
  return Object.hasOwn(settingSchemas, value);
}
