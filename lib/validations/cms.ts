import { z } from "zod";

import type { HomepageSectionType } from "@/lib/generated/prisma/enums";
import { idSchema, slugSchema } from "@/lib/validations/common";
import { homepageSectionSettingsSchemas } from "@/lib/validations/content";

/**
 * Typed content blocks for the CMS. Every draft is parsed with these on save
 * and again on publish, so the storefront only ever renders validated content.
 * Empty text inputs become `null`.
 */

// -----------------------------------------------------------------------------
// Building blocks
// -----------------------------------------------------------------------------

/** Internal path (/shop), full http(s) link, or mailto:. Never javascript: or protocol-relative. */
export const hrefSchema = z
  .string()
  .trim()
  .min(1, "Enter a link")
  .max(300, "Link is too long")
  .refine(
    (value) =>
      /^\/(?!\/)/.test(value) ||
      /^https?:\/\/[^\s]+$/i.test(value) ||
      /^mailto:[^\s]+$/i.test(value),
    "Use a path like /shop, a full https:// link, or mailto:",
  );

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .nullish()
    .transform((value) => value || null);

const optionalHref = z
  .union([hrefSchema, z.literal("")])
  .nullish()
  .transform((value) => value || null);

const optionalId = z
  .union([idSchema, z.literal("")])
  .nullish()
  .transform((value) => value || null);

const optionalDate = z
  .union([z.iso.datetime({ offset: true }), z.literal("")])
  .nullish()
  .transform((value) => value || null);

function checkWindow(
  value: { startsAt: string | null; endsAt: string | null },
  ctx: z.RefinementCtx,
) {
  if (value.startsAt && value.endsAt && new Date(value.endsAt) <= new Date(value.startsAt)) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End must be after the start" });
  }
}

function checkLinkPair(
  label: string | null,
  href: string | null,
  ctx: z.RefinementCtx,
  paths: [string, string],
) {
  if (label && !href) ctx.addIssue({ code: "custom", path: [paths[1]], message: "Add a link" });
  if (href && !label)
    ctx.addIssue({ code: "custom", path: [paths[0]], message: "Add button text" });
}

// -----------------------------------------------------------------------------
// Homepage
// -----------------------------------------------------------------------------

export const HOMEPAGE_SECTION_TYPES = [
  "HERO",
  "MARQUEE",
  "FEATURED_PRODUCTS",
  "COLLECTION_SPOTLIGHT",
  "COLLECTION_GRID",
  "CATEGORY_GRID",
  "EDITORIAL",
  "BANNER",
  "NEWSLETTER",
  "REVIEWS",
] as const satisfies readonly HomepageSectionType[];

// Compile-time check that every enum value has an editor entry.
type MissingSectionType = Exclude<HomepageSectionType, (typeof HOMEPAGE_SECTION_TYPES)[number]>;
const _allSectionTypesCovered: MissingSectionType extends never ? true : never = true;
void _allSectionTypesCovered;

export const SECTION_TYPE_INFO: Record<HomepageSectionType, { label: string; hint: string }> = {
  HERO: { label: "Hero", hint: "Full-width headline with desktop and mobile media." },
  MARQUEE: { label: "Marquee", hint: "Scrolling brand words." },
  FEATURED_PRODUCTS: { label: "Products", hint: "Hand-picked or automatic product rail." },
  COLLECTION_SPOTLIGHT: { label: "Collection spotlight", hint: "One collection with its story." },
  COLLECTION_GRID: { label: "Collection grid", hint: "Tiles for chosen collections." },
  CATEGORY_GRID: { label: "Category grid", hint: "Tiles for chosen categories." },
  EDITORIAL: { label: "Brand story", hint: "Editorial text, image, and principles." },
  BANNER: { label: "Banner", hint: "Short promotional strip with a button." },
  NEWSLETTER: { label: "Newsletter", hint: "Sign-up form and its copy." },
  REVIEWS: { label: "Reviews", hint: "Approved customer reviews." },
};

const sectionBase = {
  /** Existing HomepageSection id; omitted for sections added in the draft. */
  id: z.string().min(1).max(64).optional(),
  label: z.string().trim().min(1, "Name the section").max(80),
  isActive: z.boolean(),
  heading: optionalText(160),
  subheading: optionalText(300),
  body: optionalText(2000),
  ctaLabel: optionalText(40),
  ctaHref: optionalHref,
  mediaAssetId: optionalId,
  mobileMediaAssetId: optionalId,
  collectionId: optionalId,
  startsAt: optionalDate,
  endsAt: optionalDate,
};

function sectionSchema<T extends HomepageSectionType>(type: T) {
  return z.object({
    ...sectionBase,
    type: z.literal(type),
    settings: homepageSectionSettingsSchemas[type],
  });
}

export const homepageSectionSchema = z
  .discriminatedUnion("type", [
    sectionSchema("HERO"),
    sectionSchema("MARQUEE"),
    sectionSchema("FEATURED_PRODUCTS"),
    sectionSchema("COLLECTION_SPOTLIGHT"),
    sectionSchema("COLLECTION_GRID"),
    sectionSchema("CATEGORY_GRID"),
    sectionSchema("EDITORIAL"),
    sectionSchema("BANNER"),
    sectionSchema("NEWSLETTER"),
    sectionSchema("REVIEWS"),
  ])
  .superRefine((section, ctx) => {
    checkWindow(section, ctx);
    checkLinkPair(section.ctaLabel, section.ctaHref, ctx, ["ctaLabel", "ctaHref"]);
    if (section.type === "HERO" && !section.heading) {
      ctx.addIssue({ code: "custom", path: ["heading"], message: "A hero needs a headline" });
    }
    if (section.type === "COLLECTION_SPOTLIGHT" && !section.collectionId) {
      ctx.addIssue({ code: "custom", path: ["collectionId"], message: "Choose a collection" });
    }
    if (section.type === "FEATURED_PRODUCTS") {
      if (section.settings.source === "manual" && section.settings.productIds.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["settings", "productIds"],
          message: "Pick at least one product",
        });
      }
      if (section.settings.source === "collection" && !section.settings.collectionSlug) {
        ctx.addIssue({
          code: "custom",
          path: ["settings", "collectionSlug"],
          message: "Choose a collection",
        });
      }
    }
  });

export const homepageDocumentSchema = z
  .object({ sections: z.array(homepageSectionSchema).max(30, "Up to 30 sections") })
  .superRefine((doc, ctx) => {
    const seen = new Set<string>();
    doc.sections.forEach((section, index) => {
      if (!section.id) return;
      if (seen.has(section.id)) {
        ctx.addIssue({ code: "custom", path: ["sections", index], message: "Duplicate section" });
      }
      seen.add(section.id);
    });
  });

export type HomepageSectionInput = z.input<typeof homepageSectionSchema>;
export type HomepageSectionData = z.output<typeof homepageSectionSchema>;
export type HomepageDocument = z.output<typeof homepageDocumentSchema>;

// -----------------------------------------------------------------------------
// Navigation
// -----------------------------------------------------------------------------

const navLinkSchema = z.object({
  label: z.string().trim().min(1, "Enter a label").max(40),
  href: hrefSchema,
  openInNewTab: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

const headerItemSchema = navLinkSchema.extend({
  /** One level of children: shown in the mega menu / mobile drill-down. */
  children: z.array(navLinkSchema).max(12, "Up to 12 links per menu").default([]),
});

export const navigationDocumentSchema = z.object({
  header: z.array(headerItemSchema).max(10, "Up to 10 top-level items"),
  footerShop: z.array(navLinkSchema).max(12, "Up to 12 links"),
  footerHelp: z.array(navLinkSchema).max(12, "Up to 12 links"),
  footerCompany: z.array(navLinkSchema).max(12, "Up to 12 links"),
});

export type NavigationDocument = z.output<typeof navigationDocumentSchema>;
export type NavigationDocumentInput = z.input<typeof navigationDocumentSchema>;

/** Navigation document field → NavigationItem.menu. */
export const NAVIGATION_MENUS = {
  header: "HEADER",
  footerShop: "FOOTER_SHOP",
  footerHelp: "FOOTER_HELP",
  footerCompany: "FOOTER_COMPANY",
} as const;

// -----------------------------------------------------------------------------
// Announcement bar
// -----------------------------------------------------------------------------

export const announcementSchema = z
  .object({
    id: z.string().min(1).max(64).optional(),
    message: z.string().trim().min(1, "Enter a message").max(140),
    linkLabel: optionalText(30),
    linkHref: optionalHref,
    isActive: z.boolean(),
    startsAt: optionalDate,
    endsAt: optionalDate,
  })
  .superRefine((item, ctx) => {
    checkWindow(item, ctx);
    checkLinkPair(item.linkLabel, item.linkHref, ctx, ["linkLabel", "linkHref"]);
  });

export const announcementsDocumentSchema = z.object({
  items: z.array(announcementSchema).max(10, "Up to 10 messages"),
});

export type AnnouncementsDocument = z.output<typeof announcementsDocumentSchema>;
export type AnnouncementsDocumentInput = z.input<typeof announcementsDocumentSchema>;

// -----------------------------------------------------------------------------
// Footer copy
// -----------------------------------------------------------------------------

export const footerDocumentSchema = z.object({
  tagline: z.string().trim().min(1, "Enter a tagline").max(120),
  /** Small line opposite the copyright notice. */
  bottomLine: z.string().trim().max(120).default(""),
  showPaymentMethods: z.boolean().default(true),
});

export type FooterDocument = z.output<typeof footerDocumentSchema>;

export const FOOTER_DEFAULTS: FooterDocument = {
  tagline: "Worn in. Built to outlast.",
  bottomLine: "Vintage streetwear · Est. in the underground",
  showPaymentMethods: true,
};

// -----------------------------------------------------------------------------
// Documents
// -----------------------------------------------------------------------------

export const CONTENT_DOCUMENTS = {
  homepage: { label: "Homepage", schema: homepageDocumentSchema },
  navigation: { label: "Navigation", schema: navigationDocumentSchema },
  announcements: { label: "Announcement bar", schema: announcementsDocumentSchema },
  footer: { label: "Footer", schema: footerDocumentSchema },
} as const;

export type ContentDocumentKey = keyof typeof CONTENT_DOCUMENTS;
export type ContentDocumentValue<K extends ContentDocumentKey> = z.output<
  (typeof CONTENT_DOCUMENTS)[K]["schema"]
>;

export const CONTENT_DOCUMENT_KEYS = Object.keys(CONTENT_DOCUMENTS) as ContentDocumentKey[];

export function isContentDocumentKey(value: string): value is ContentDocumentKey {
  return Object.hasOwn(CONTENT_DOCUMENTS, value);
}

// -----------------------------------------------------------------------------
// Content pages
// -----------------------------------------------------------------------------

export const PAGE_BLOCK_TYPES = ["markdown", "faq", "contact", "sizeGuides"] as const;
export type PageBlockType = (typeof PAGE_BLOCK_TYPES)[number];

export const PAGE_BLOCK_INFO: Record<PageBlockType, { label: string; hint: string }> = {
  markdown: { label: "Text", hint: "Headings, paragraphs, lists, and links (Markdown)." },
  faq: { label: "FAQ", hint: "Questions and answers, shown as an accordion." },
  contact: { label: "Contact details", hint: "Support email and social links from Settings." },
  sizeGuides: { label: "Size guides", hint: "Measurement tables from your size guides." },
};

export const pageBlockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("markdown"),
    body: z.string().trim().min(1, "Write something").max(20_000),
  }),
  z.object({
    type: z.literal("faq"),
    heading: optionalText(120),
    items: z
      .array(
        z.object({
          question: z.string().trim().min(1, "Enter the question").max(200),
          answer: z.string().trim().min(1, "Enter the answer").max(3000),
        }),
      )
      .min(1, "Add a question")
      .max(60),
  }),
  z.object({
    type: z.literal("contact"),
    heading: optionalText(120),
    note: optionalText(500),
  }),
  z.object({
    type: z.literal("sizeGuides"),
    heading: optionalText(120),
    /** Empty means every size guide. */
    sizeGuideIds: z.array(idSchema).max(10).default([]),
  }),
]);

export type PageBlock = z.output<typeof pageBlockSchema>;
export type PageBlockInput = z.input<typeof pageBlockSchema>;

export const pageContentSchema = z.object({
  title: z.string().trim().min(1, "Enter a title").max(120),
  excerpt: optionalText(300),
  blocks: z.array(pageBlockSchema).min(1, "Add at least one block").max(30),
  seoTitle: optionalText(70),
  seoDescription: optionalText(170),
});

export type PageContent = z.output<typeof pageContentSchema>;
export type PageContentInput = z.input<typeof pageContentSchema>;

export const newPageSchema = z.object({
  title: z.string().trim().min(1, "Enter a title").max(120),
  slug: slugSchema,
});

/** The store's standard pages, created from these templates when missing. */
export const STANDARD_PAGES: ReadonlyArray<{
  slug: string;
  title: string;
  blocks: PageBlock[];
}> = [
  { slug: "about", title: "About", blocks: [{ type: "markdown", body: "Tell your story here." }] },
  {
    slug: "contact",
    title: "Contact",
    blocks: [{ type: "contact", heading: "Get in touch", note: null }],
  },
  {
    slug: "faq",
    title: "FAQs",
    blocks: [
      {
        type: "faq",
        heading: null,
        items: [{ question: "How do your sizes run?", answer: "Add your answer here." }],
      },
    ],
  },
  {
    slug: "shipping",
    title: "Shipping",
    blocks: [{ type: "markdown", body: "Shipping rates and timings." }],
  },
  {
    slug: "returns",
    title: "Returns",
    blocks: [{ type: "markdown", body: "Your returns policy." }],
  },
  {
    slug: "privacy",
    title: "Privacy policy",
    blocks: [{ type: "markdown", body: "How you handle personal data." }],
  },
  {
    slug: "terms",
    title: "Terms of service",
    blocks: [{ type: "markdown", body: "The rules of the store." }],
  },
  {
    slug: "size-guide",
    title: "Size guide",
    blocks: [{ type: "sizeGuides", heading: null, sizeGuideIds: [] }],
  },
];
