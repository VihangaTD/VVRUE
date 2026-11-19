import { BRAND } from "@/lib/brand";
import { env } from "@/lib/env";

export type NavItem = {
  title: string;
  href: string;
  children?: NavItem[];
};

/**
 * Static site configuration (brand values come from lib/brand.ts). Merchandisable content (products, prices,
 * promotions, banners, menus) lives in the database; the navigation here is
 * only the fallback used when no menu has been configured yet.
 */
export const siteConfig = {
  name: BRAND.name,
  legalName: BRAND.legalName,
  tagline: BRAND.tagline,
  description: BRAND.description,
  url: env.NEXT_PUBLIC_SITE_URL,
  locale: "en-US",
  currency: env.NEXT_PUBLIC_DEFAULT_CURRENCY,
  /** IANA zone used for server-rendered dates so server and client output match. */
  timeZone: "UTC",
  keywords: [
    "vintage streetwear",
    "oversized t-shirts",
    "heavyweight hoodies",
    "washed tees",
    "90s streetwear",
    BRAND.name,
  ],
  themeColor: {
    light: "#EDE5D6",
    dark: "#181817",
  },
  mainNav: [
    {
      title: "Shop",
      href: "/shop",
      children: [
        { title: "All products", href: "/shop" },
        { title: "T-Shirts", href: "/collections/t-shirts" },
        { title: "Hoodies", href: "/collections/hoodies" },
        { title: "New arrivals", href: "/new-arrivals" },
        { title: "Best sellers", href: "/best-sellers" },
        { title: "Sale", href: "/sale" },
      ],
    },
    { title: "T-Shirts", href: "/collections/t-shirts" },
    { title: "Hoodies", href: "/collections/hoodies" },
    { title: "New Drops", href: "/new-arrivals" },
    { title: "Collections", href: "/collections" },
    { title: "Sale", href: "/sale" },
    { title: "About", href: "/pages/about" },
  ] satisfies NavItem[],
  footerNav: {
    shop: [
      { title: "New drops", href: "/new-arrivals" },
      { title: "T-Shirts", href: "/collections/t-shirts" },
      { title: "Hoodies", href: "/collections/hoodies" },
    ],
    help: [
      { title: "FAQs", href: "/pages/faq" },
      { title: "Size guide", href: "/pages/size-guide" },
      { title: "Shipping", href: "/pages/shipping" },
      { title: "Returns", href: "/pages/returns" },
      { title: "Contact", href: "/pages/contact" },
    ],
    company: [
      { title: "About", href: "/pages/about" },
      { title: "Privacy", href: "/pages/privacy" },
      { title: "Terms", href: "/pages/terms" },
    ],
  } satisfies Record<string, NavItem[]>,
} as const;

export type SiteConfig = typeof siteConfig;
