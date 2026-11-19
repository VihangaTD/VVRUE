import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";

import { CACHE_TAGS } from "@/lib/cache-tags";
import { prisma } from "@/lib/db/prisma";
import { siteConfig, type NavItem } from "@/lib/site-config";
import { listCollections } from "@/lib/services/catalog";
import { getDraftValue, getPublishedFooter } from "@/lib/services/cms";
import { getActiveBanners, getNavigation, type NavigationNode } from "@/lib/services/content";
import { getSetting } from "@/lib/services/settings";
import type { FooterDocument, NavigationDocument } from "@/lib/validations/cms";
import { SOCIAL_LABELS, type PaymentMethod } from "@/lib/validations/settings";

/**
 * Data for the storefront "chrome" (announcement strip, header, mega menu,
 * footer). Cached and tag-invalidated so every page shares one prerendered
 * copy instead of querying per request.
 */

export type ChromeNavItem = {
  label: string;
  href: string;
  external: boolean;
  children: ChromeNavItem[];
};

export type ChromeCollection = {
  slug: string;
  name: string;
  description: string | null;
  image: { url: string; alt: string; width: number; height: number } | null;
};

export type ChromeAnnouncement = {
  id: string;
  message: string;
  linkLabel: string | null;
  linkHref: string | null;
};

export type StoreChrome = {
  announcements: ChromeAnnouncement[];
  headerNav: ChromeNavItem[];
  featuredCollections: ChromeCollection[];
  footer: {
    shop: ChromeNavItem[];
    help: ChromeNavItem[];
    company: ChromeNavItem[];
    social: ChromeNavItem[];
  };
  acceptedPayments: PaymentMethod[];
  demoMode: boolean;
  storeName: string;
  legalName: string;
  /** Uploaded logo (Settings → Branding); null means the built-in wordmark. */
  logo: { url: string; alt: string; width: number; height: number } | null;
  footerCopy: FooterDocument;
  /** True while an admin previews unpublished content (Draft Mode). */
  previewing: boolean;
};

type DraftLink = NavigationDocument["footerShop"][number];

/** Draft menu items (preview only): hidden items are left out like on the live site. */
function fromDraft(items: ReadonlyArray<DraftLink & { children?: DraftLink[] }>): ChromeNavItem[] {
  return items
    .filter((item) => item.isActive)
    .map((item) => ({
      label: item.label,
      href: item.href,
      external: item.openInNewTab || /^https?:\/\//.test(item.href),
      children: fromDraft(item.children ?? []),
    }));
}

function fromNode(node: NavigationNode): ChromeNavItem {
  return {
    label: node.label,
    href: node.href,
    external: node.openInNewTab || /^https?:\/\//.test(node.href),
    children: node.children.map(fromNode),
  };
}

function fromConfig(item: NavItem): ChromeNavItem {
  return {
    label: item.title,
    href: item.href,
    external: /^https?:\/\//.test(item.href),
    children: (item.children ?? []).map(fromConfig),
  };
}

/** Database menus with the code defaults as a fallback for empty installs. */
function withFallback(nodes: NavigationNode[], fallback: readonly NavItem[]): ChromeNavItem[] {
  return nodes.length > 0 ? nodes.map(fromNode) : fallback.map(fromConfig);
}

export async function getStoreChrome(): Promise<StoreChrome> {
  "use cache";
  cacheLife("minutes");
  cacheTag(
    CACHE_TAGS.navigation,
    CACHE_TAGS.banners,
    CACHE_TAGS.collections,
    CACHE_TAGS.settings,
    CACHE_TAGS.content,
  );

  const { isEnabled: previewing } = await draftMode();
  const [
    header,
    footerShop,
    footerHelp,
    footerCompany,
    footerSocial,
    banners,
    collections,
    store,
    publishedFooter,
    drafts,
  ] = await Promise.all([
    getNavigation("HEADER"),
    getNavigation("FOOTER_SHOP"),
    getNavigation("FOOTER_HELP"),
    getNavigation("FOOTER_COMPANY"),
    getNavigation("FOOTER_SOCIAL"),
    getActiveBanners("ANNOUNCEMENT_BAR"),
    listCollections(),
    getSetting("store"),
    getPublishedFooter(prisma),
    previewing
      ? Promise.all([
          getDraftValue("navigation"),
          getDraftValue("announcements"),
          getDraftValue("footer"),
        ])
      : Promise.resolve([null, null, null] as const),
  ]);
  const [draftNavigation, draftAnnouncements, draftFooter] = drafts;
  const now = new Date();
  const logo = store.logoMediaId
    ? await prisma.mediaAsset.findFirst({
        where: { id: store.logoMediaId, resourceType: "IMAGE" },
        select: { url: true, alt: true, width: true, height: true },
      })
    : null;
  const social = store.socialLinks.length
    ? store.socialLinks.map((link) => ({
        label: SOCIAL_LABELS[link.platform],
        href: link.url,
        external: true,
        children: [],
      }))
    : withFallback(footerSocial, []);

  const featured = collections.filter((collection) => collection.isFeatured);
  return {
    announcements: draftAnnouncements
      ? draftAnnouncements.items
          .filter(
            (item) =>
              item.isActive &&
              (!item.startsAt || new Date(item.startsAt) <= now) &&
              (!item.endsAt || new Date(item.endsAt) > now),
          )
          .map((item, index) => ({
            id: item.id ?? `draft-${index}`,
            message: item.message,
            linkLabel: item.linkLabel,
            linkHref: item.linkHref,
          }))
      : banners.map((banner) => ({
          id: banner.id,
          message: banner.message,
          linkLabel: banner.linkLabel,
          linkHref: banner.linkHref,
        })),
    headerNav: draftNavigation
      ? fromDraft(draftNavigation.header)
      : withFallback(header, siteConfig.mainNav),
    featuredCollections: (featured.length > 0 ? featured : collections)
      .slice(0, 3)
      .map((collection) => ({
        slug: collection.slug,
        name: collection.name,
        description: collection.description,
        image: collection.heroImage
          ? {
              url: collection.heroImage.url,
              alt: collection.heroImage.alt ?? collection.name,
              width: collection.heroImage.width ?? 1600,
              height: collection.heroImage.height ?? 900,
            }
          : null,
      })),
    footer: draftNavigation
      ? {
          shop: fromDraft(draftNavigation.footerShop),
          help: fromDraft(draftNavigation.footerHelp),
          company: fromDraft(draftNavigation.footerCompany),
          social,
        }
      : {
          shop: withFallback(footerShop, siteConfig.footerNav.shop),
          help: withFallback(footerHelp, siteConfig.footerNav.help),
          company: withFallback(footerCompany, siteConfig.footerNav.company),
          social,
        },
    acceptedPayments: store.acceptedPayments,
    demoMode: store.demoMode,
    storeName: store.name,
    legalName: store.legalName,
    logo: logo
      ? {
          url: logo.url,
          alt: logo.alt ?? store.name,
          width: logo.width ?? 240,
          height: logo.height ?? 80,
        }
      : null,
    footerCopy: draftFooter ?? publishedFooter,
    previewing,
  };
}
