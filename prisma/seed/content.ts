/**
 * DEMONSTRATION CONTENT ONLY — editorial copy, pages, menus, and settings for
 * the fictional demo store. Replace before launch.
 */
import type { PageBlock } from "../../lib/validations/cms";
import type { SettingKey, SettingValue } from "../../lib/validations/settings";
import { BRAND } from "../../lib/brand";

export const DEMO_SETTINGS: { [K in SettingKey]: SettingValue<K> } = {
  store: {
    name: BRAND.name,
    legalName: BRAND.legalName,
    description: `${BRAND.name} is a vintage streetwear label making heavyweight oversized tees and hoodies with washed textures, 90s attitude, and timeless cuts.`,
    supportEmail: "support@example.com",
    notificationEmail: null,
    socialLinks: [
      { platform: "instagram", url: "https://www.instagram.com/" },
      { platform: "tiktok", url: "https://www.tiktok.com/" },
    ],
    logoMediaId: null,
    faviconMediaId: null,
    demoMode: true,
    acceptedPayments: ["visa", "mastercard", "amex", "apple-pay", "google-pay", "paypal"],
  },
  shipping: {
    currency: "USD",
    methods: [
      {
        code: "standard",
        name: "Standard",
        description: "Tracked, 3–7 business days",
        price: 800,
        minDays: 3,
        maxDays: 7,
        countries: ["US"],
      },
      {
        code: "express",
        name: "Express",
        description: "Tracked, 1–3 business days",
        price: 2000,
        minDays: 1,
        maxDays: 3,
        countries: ["US"],
      },
      {
        code: "international",
        name: "International",
        description: "Tracked, 6–12 business days. Import duties may apply.",
        price: 2500,
        minDays: 6,
        maxDays: 12,
        countries: ["CA", "GB", "AU"],
      },
    ],
    freeShippingThreshold: 15_000,
    freeShippingMethodCode: "standard",
    allowedCountries: ["US", "CA", "GB", "AU"],
  },
  // Demo rates only; real tax depends on your nexus and should come from an accountant or tax service.
  tax: {
    enabled: true,
    rateBps: 800,
    label: "Tax (demo rates)",
    applyToShipping: false,
    rates: [
      { country: "US", region: "NY", rateBps: 888 },
      { country: "US", region: "OR", rateBps: 0 },
      { country: "CA", rateBps: 500 },
      { country: "GB", rateBps: 0 },
      { country: "AU", rateBps: 0 },
    ],
  },
  checkout: { reservationMinutes: 30, cartTtlDays: 30, maxQuantityPerLine: 10 },
  payments: { providers: ["STRIPE", "PAYPAL"] },
  seo: {
    titleTemplate: `%s | ${BRAND.name}`,
    defaultTitle: `${BRAND.name} | Vintage Streetwear`,
    defaultDescription: `Vintage streetwear from ${BRAND.name}: heavyweight oversized tees and hoodies with washed textures and 90s attitude.`,
    ogImageMediaId: null,
    keywords: ["vintage streetwear", "oversized t-shirts", "heavyweight hoodies", "washed tees"],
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

export const DEMO_SIZE_GUIDES = [
  {
    slug: "oversized-tee",
    name: "Oversized tee fit",
    description: "Measured flat, in centimetres. Size down for a closer fit.",
    fitNotes: "Boxy and dropped-shoulder by design. Most people take their usual size.",
    measurements: {
      columns: ["Chest width", "Body length", "Sleeve length"],
      rows: [
        { size: "XS", values: [56, 69, 22] },
        { size: "S", values: [58, 71, 23] },
        { size: "M", values: [61, 73, 24] },
        { size: "L", values: [64, 75, 25] },
        { size: "XL", values: [67, 77, 26] },
        { size: "XXL", values: [70, 79, 27] },
      ],
    },
  },
  {
    slug: "regular-tee",
    name: "Regular tee fit",
    description: "Measured flat, in centimetres.",
    fitNotes: "True to size with a slightly tapered body.",
    measurements: {
      columns: ["Chest width", "Body length", "Sleeve length"],
      rows: [
        { size: "XS", values: [46, 66, 19] },
        { size: "S", values: [49, 69, 20] },
        { size: "M", values: [52, 71, 21] },
        { size: "L", values: [55, 73, 22] },
        { size: "XL", values: [58, 75, 23] },
        { size: "XXL", values: [62, 77, 24] },
      ],
    },
  },
  {
    slug: "hoodie",
    name: "Hoodie fit",
    description: "Measured flat, in centimetres. Sleeve is measured from centre back.",
    fitNotes: "Roomy through the body. Size down if you prefer a regular fit.",
    measurements: {
      columns: ["Chest width", "Body length", "Sleeve (centre back)"],
      rows: [
        { size: "XS", values: [60, 64, 84] },
        { size: "S", values: [63, 66, 86] },
        { size: "M", values: [66, 68, 88] },
        { size: "L", values: [69, 70, 90] },
        { size: "XL", values: [72, 72, 92] },
        { size: "XXL", values: [75, 74, 94] },
      ],
    },
  },
] as const;

export type DemoNavItem = { label: string; href: string; children?: DemoNavItem[] };

/** Store navigation. Items with children render as mega-menu / drill-down panels. */
export const DEMO_NAVIGATION: Record<
  "HEADER" | "FOOTER_SHOP" | "FOOTER_HELP" | "FOOTER_COMPANY" | "FOOTER_SOCIAL",
  DemoNavItem[]
> = {
  HEADER: [
    {
      label: "Shop",
      href: "/shop",
      children: [
        { label: "All products", href: "/shop" },
        { label: "T-Shirts", href: "/collections/t-shirts" },
        { label: "Hoodies", href: "/collections/hoodies" },
        { label: "New arrivals", href: "/new-arrivals" },
        { label: "Best sellers", href: "/best-sellers" },
        { label: "Sale", href: "/sale" },
      ],
    },
    { label: "T-Shirts", href: "/collections/t-shirts" },
    { label: "Hoodies", href: "/collections/hoodies" },
    { label: "New Drops", href: "/new-arrivals" },
    {
      label: "Collections",
      href: "/collections",
      children: [
        { label: "Archive Drop 01", href: "/collections/archive-drop-01" },
        { label: "The Washed Series", href: "/collections/washed-series" },
        { label: "Essentials", href: "/collections/essentials" },
        { label: "All collections", href: "/collections" },
      ],
    },
    { label: "Sale", href: "/sale" },
    { label: "About", href: "/pages/about" },
  ],
  FOOTER_SHOP: [
    { label: "Shop all", href: "/shop" },
    { label: "T-Shirts", href: "/collections/t-shirts" },
    { label: "Hoodies", href: "/collections/hoodies" },
    { label: "New drops", href: "/new-arrivals" },
    { label: "Collections", href: "/collections" },
    { label: "Sale", href: "/sale" },
  ],
  FOOTER_HELP: [
    { label: "FAQs", href: "/pages/faq" },
    { label: "Size guide", href: "/pages/size-guide" },
    { label: "Shipping", href: "/pages/shipping" },
    { label: "Returns", href: "/pages/returns" },
    { label: "Contact", href: "/pages/contact" },
  ],
  FOOTER_COMPANY: [
    { label: "About", href: "/pages/about" },
    { label: "Privacy", href: "/pages/privacy" },
    { label: "Terms", href: "/pages/terms" },
  ],
  // Add real profile URLs here (or in the admin later); empty menus are hidden.
  FOOTER_SOCIAL: [],
};

const DEMO_NOTICE = `> **Demo content.** This page is placeholder copy for the ${BRAND.name} demo store. Replace it before launch.\n\n`;

const md = (body: string): PageBlock => ({ type: "markdown", body });

export const DEMO_PAGES: ReadonlyArray<{
  slug: string;
  title: string;
  excerpt: string;
  blocks: PageBlock[];
}> = [
  {
    slug: "about",
    title: `About ${BRAND.name}`,
    excerpt: "A small label making heavyweight basics that age well.",
    blocks: [
      md(
        `${DEMO_NOTICE}${BRAND.name} makes oversized tees and hoodies in heavy cotton, then washes, dyes, and softens every piece so it feels like something you've owned for years.

We release in small batches, keep the palette tight, and design for fading, not against it.`,
      ),
    ],
  },
  {
    slug: "shipping",
    title: "Shipping",
    excerpt: "Rates, timings, and where we ship.",
    blocks: [
      md(
        `${DEMO_NOTICE}## Rates

- **Standard** (3–7 business days): $8, free on orders over $150
- **Express** (1–3 business days): $20

## Where we ship

United States, Canada, United Kingdom, and Australia.

## Tracking

You'll receive a tracking link by email as soon as your order leaves us.`,
      ),
    ],
  },
  {
    slug: "returns",
    title: "Returns & exchanges",
    excerpt: "30 days to change your mind.",
    blocks: [
      md(
        `${DEMO_NOTICE}Unworn, unwashed items can be returned within 30 days of delivery for a refund to the original payment method.

Sale items are final sale unless faulty. Start a return by emailing support with your order number.`,
      ),
    ],
  },
  {
    slug: "size-guide",
    title: "Size guide",
    excerpt: "How our oversized and regular fits measure up.",
    blocks: [
      md(
        `${DEMO_NOTICE}Every product page shows exact measurements for that piece. As a rule: our oversized tees and hoodies are cut roomy, so take your usual size for the intended fit, or size down for a closer one.`,
      ),
      { type: "sizeGuides", heading: "Measurements", sizeGuideIds: [] },
    ],
  },
  {
    slug: "contact",
    title: "Contact",
    excerpt: "Get in touch.",
    blocks: [
      md(DEMO_NOTICE.trim()),
      {
        type: "contact",
        heading: null,
        note: "Include your order number if you have one. We reply within two business days.",
      },
    ],
  },
  {
    slug: "faq",
    title: "FAQs",
    excerpt: "Sizing, shipping, returns, and care.",
    blocks: [
      md(DEMO_NOTICE.trim()),
      {
        type: "faq",
        heading: null,
        items: [
          {
            question: "How do your sizes run?",
            answer:
              "Our tees and hoodies are cut oversized. Take your usual size for the intended boxy fit, or size down for something closer. Every product page lists exact measurements.",
          },
          {
            question: "When will my order ship?",
            answer:
              "Orders placed before 2pm ET on business days ship the same day. Standard delivery takes 3–7 business days.",
          },
          {
            question: "Can I return something?",
            answer:
              "Yes — unworn, unwashed items within 30 days of delivery. See [Returns](/pages/returns).",
          },
          {
            question: "How should I wash vintage-washed pieces?",
            answer:
              "Cold, inside out, with similar colours. Hang dry if you can. Some fading is part of the design.",
          },
          {
            question: "Which payment methods do you accept?",
            answer: "Major cards, Apple Pay and Google Pay through Stripe, and PayPal.",
          },
        ],
      },
    ],
  },
  {
    slug: "privacy",
    title: "Privacy policy",
    excerpt: "How we handle your data.",
    blocks: [
      md(
        `${DEMO_NOTICE}We collect only what we need to fulfil orders and, if you opt in, send our newsletter. Card details are handled by our payment providers and never touch our servers.`,
      ),
    ],
  },
  {
    slug: "terms",
    title: "Terms of service",
    excerpt: "The rules of the store.",
    blocks: [
      md(
        `${DEMO_NOTICE}By placing an order you agree to these terms. Prices are shown in USD and include no duties for international orders.`,
      ),
    ],
  },
];

export const DEMO_REVIEWS = [
  {
    product: "archive-box-tee",
    authorName: "Jordan M.",
    email: "jordan.demo@example.com",
    rating: 5,
    title: "Heaviest tee I own",
    body: "Thick, boxy, and the collar hasn't stretched after a dozen washes. Instantly my most-worn shirt.",
    fitFeedback: "True to size",
  },
  {
    product: "archive-box-tee",
    authorName: "Priya K.",
    email: "priya.demo@example.com",
    rating: 4,
    title: "Great fabric, wide cut",
    body: "Love the weight and the washed black. It's very wide, which is the point, but I sized down.",
    fitFeedback: "Runs large",
  },
  {
    product: "washed-heavyweight-hoodie",
    authorName: "Alex R.",
    email: "alex.demo@example.com",
    rating: 5,
    title: "Feels vintage out of the bag",
    body: "The wash is perfect and the fleece is unreal. The hood actually holds its shape.",
    fitFeedback: "True to size",
  },
  {
    product: "washed-heavyweight-hoodie",
    authorName: "Sam T.",
    email: "sam.demo@example.com",
    rating: 5,
    title: "Worth it",
    body: "Expensive, but it's the best hoodie I've bought. Olive colour is muted and versatile.",
    fitFeedback: "True to size",
  },
  {
    product: "tour-96-graphic-tee",
    authorName: "Casey L.",
    email: "casey.demo@example.com",
    rating: 4,
    title: "Fun back print",
    body: "The fake tour dates get comments every time. Print is soft and already a little cracked.",
    fitFeedback: "Runs large",
  },
  {
    product: "faded-logo-heavyweight-tee",
    authorName: "Riley P.",
    email: "riley.demo@example.com",
    rating: 5,
    title: "Perfect fade",
    body: "Looks like I found it in a thrift store, in the best way. Sturdy fabric.",
    fitFeedback: "True to size",
  },
  {
    product: "acid-wash-zip-hoodie",
    authorName: "Morgan D.",
    email: "morgan.demo@example.com",
    rating: 4,
    title: "Unique wash",
    body: "Mine has a heavier bleach pattern on one sleeve; I love that each one is different.",
    fitFeedback: "True to size",
  },
  {
    product: "everyday-regular-tee",
    authorName: "Taylor B.",
    email: "taylor.demo@example.com",
    rating: 3,
    title: "Good basic",
    body: "Nice layering tee. Thinner than the heavyweights, which is expected, but I prefer the boxy ones.",
    fitFeedback: "Runs small",
  },
] as const;
