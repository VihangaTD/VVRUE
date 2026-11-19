import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";

import { CACHE_TAGS } from "@/lib/cache-tags";
import { prisma } from "@/lib/db/prisma";
import type { MediaResourceType } from "@/lib/generated/prisma/enums";
import {
  getProductCardsByIds,
  listPublishedProducts,
  publishedProductWhere,
  type ProductCard,
} from "@/lib/services/catalog";
import { getDraftValue } from "@/lib/services/cms";
import { getHomepageSections, type HomepageSection } from "@/lib/services/content";
import { getBestSellerProducts } from "@/lib/services/merchandising";
import { getStoreReviewSummary, listRecentApprovedReviews } from "@/lib/services/reviews";
import { getSetting } from "@/lib/services/settings";
import type { HomepageDocument } from "@/lib/validations/cms";
import type { HomepageSectionSettings } from "@/lib/validations/content";

/**
 * Resolves CMS homepage sections (HomepageSection rows, in position order)
 * into render-ready props. Each section type maps to one component, so the
 * future admin can add, reorder, schedule, and edit sections without code.
 * Product sections with no products are dropped instead of rendering empty.
 */

export type Media = {
  url: string;
  alt: string;
  width: number;
  height: number;
  type: MediaResourceType;
};

export type Link = { label: string; href: string };

function toMedia(
  asset: {
    url: string;
    alt: string | null;
    width: number | null;
    height: number | null;
    resourceType: MediaResourceType;
  } | null,
  fallbackAlt: string,
): Media | null {
  if (!asset) return null;
  return {
    url: asset.url,
    alt: asset.alt ?? fallbackAlt,
    width: asset.width ?? 1600,
    height: asset.height ?? 1000,
    type: asset.resourceType,
  };
}

function cta(label: string | null, href: string | null): Link | null {
  return label && href ? { label, href } : null;
}

export type ResolvedSection =
  | {
      kind: "hero";
      id: string;
      heading: string;
      subheading: string | null;
      eyebrow: string | null;
      primary: Link | null;
      secondary: Link | null;
      media: Media | null;
      mobileMedia: Media | null;
      align: "left" | "center";
      overlay: number;
    }
  | { kind: "marquee"; id: string; items: string[]; speedSeconds: number; rows: 1 | 2 }
  | {
      kind: "products";
      id: string;
      heading: string;
      subheading: string | null;
      cta: Link | null;
      layout: "grid" | "rail";
      products: ProductCard[];
    }
  | {
      kind: "categories";
      id: string;
      heading: string;
      tiles: Array<{
        name: string;
        slug: string;
        description: string | null;
        productCount: number;
        image: Media | null;
      }>;
    }
  | {
      kind: "collection";
      id: string;
      heading: string;
      subheading: string | null;
      body: string | null;
      cta: Link | null;
      media: Media | null;
      theme: "light" | "dark";
      products: ProductCard[];
    }
  | {
      kind: "editorial";
      id: string;
      heading: string;
      body: string | null;
      cta: Link | null;
      media: Media | null;
      layout: HomepageSectionSettings<"EDITORIAL">["layout"];
      theme: "light" | "dark";
      points: HomepageSectionSettings<"EDITORIAL">["points"];
    }
  | {
      kind: "reviews";
      id: string;
      heading: string;
      reviews: Awaited<ReturnType<typeof listRecentApprovedReviews>>;
      summary: { count: number; average: number | null };
      demoMode: boolean;
    }
  | {
      kind: "newsletter";
      id: string;
      heading: string;
      body: string | null;
      source: string;
      copy: Omit<HomepageSectionSettings<"NEWSLETTER">, "source">;
    }
  | {
      kind: "banner";
      id: string;
      heading: string;
      body: string | null;
      cta: Link | null;
      theme: "light" | "dark" | "rust";
    };

async function productsFor(settings: HomepageSectionSettings<"FEATURED_PRODUCTS">, now: Date) {
  const { limit } = settings;
  switch (settings.source) {
    case "manual":
      return getProductCardsByIds(settings.productIds.slice(0, limit), { now });
    case "newest":
      return (await listPublishedProducts({ sort: "newest", pageSize: limit }, { now })).items;
    case "new-arrivals":
      return (
        await listPublishedProducts({ newArrival: true, sort: "newest", pageSize: limit }, { now })
      ).items;
    case "featured":
      return (
        await listPublishedProducts({ featured: true, sort: "featured", pageSize: limit }, { now })
      ).items;
    case "sale":
      return (
        await listPublishedProducts({ onSale: true, sort: "featured", pageSize: limit }, { now })
      ).items;
    case "collection":
      return settings.collectionSlug
        ? (
            await listPublishedProducts(
              { collectionSlug: settings.collectionSlug, pageSize: limit },
              { now },
            )
          ).items
        : [];
    case "best-sellers":
      return (
        await getBestSellerProducts({
          limit,
          windowDays: settings.windowDays,
          fallback: settings.fallback,
          now,
        })
      ).items;
  }
}

async function resolveSection(
  section: HomepageSection,
  now: Date,
): Promise<ResolvedSection | null> {
  const heading = section.heading ?? section.label;
  switch (section.type) {
    case "HERO":
      return {
        kind: "hero",
        id: section.id,
        heading,
        subheading: section.subheading,
        eyebrow: section.settings.eyebrow ?? null,
        primary: cta(section.ctaLabel, section.ctaHref),
        secondary: section.settings.secondaryCta ?? null,
        media: toMedia(section.mediaAsset, heading),
        mobileMedia: toMedia(section.mobileMediaAsset, heading),
        align: section.settings.align,
        overlay: section.settings.overlay,
      };
    case "MARQUEE":
      return {
        kind: "marquee",
        id: section.id,
        items: section.settings.items,
        speedSeconds: section.settings.speedSeconds,
        rows: section.settings.rows,
      };
    case "FEATURED_PRODUCTS": {
      const products = await productsFor(section.settings, now);
      if (products.length === 0) return null;
      return {
        kind: "products",
        id: section.id,
        heading,
        subheading: section.subheading,
        cta: cta(section.ctaLabel, section.ctaHref),
        layout: section.settings.layout,
        products,
      };
    }
    case "CATEGORY_GRID": {
      const categories = await prisma.productCategory.findMany({
        where: { slug: { in: section.settings.categorySlugs }, isActive: true },
        include: {
          image: {
            select: { url: true, alt: true, width: true, height: true, resourceType: true },
          },
          _count: { select: { products: { where: publishedProductWhere } } },
        },
      });
      const order = new Map(section.settings.categorySlugs.map((slug, index) => [slug, index]));
      const tiles = categories
        .sort((a, b) => (order.get(a.slug) ?? 0) - (order.get(b.slug) ?? 0))
        .map((category) => ({
          name: category.name,
          slug: category.slug,
          description: category.description,
          productCount: category._count.products,
          image: toMedia(category.image, category.name),
        }));
      return tiles.length > 0 ? { kind: "categories", id: section.id, heading, tiles } : null;
    }
    case "COLLECTION_SPOTLIGHT": {
      const products =
        section.collection && section.settings.limit > 0
          ? (
              await listPublishedProducts(
                { collectionSlug: section.collection.slug, pageSize: section.settings.limit },
                { now },
              )
            ).items
          : [];
      return {
        kind: "collection",
        id: section.id,
        heading: section.heading ?? section.collection?.name ?? section.label,
        subheading: section.subheading,
        body: section.body,
        cta:
          cta(section.ctaLabel, section.ctaHref) ??
          (section.collection
            ? { label: "Explore", href: `/collections/${section.collection.slug}` }
            : null),
        media: toMedia(section.mediaAsset, heading),
        theme: section.settings.theme,
        products,
      };
    }
    case "EDITORIAL":
      return {
        kind: "editorial",
        id: section.id,
        heading,
        body: section.body,
        cta: cta(section.ctaLabel, section.ctaHref),
        media: toMedia(section.mediaAsset, heading),
        layout: section.settings.layout,
        theme: section.settings.theme,
        points: section.settings.points,
      };
    case "REVIEWS": {
      const [reviews, summary, store] = await Promise.all([
        listRecentApprovedReviews(section.settings),
        getStoreReviewSummary(),
        getSetting("store"),
      ]);
      // No reviews → no section. Social proof is never invented.
      if (reviews.length === 0) return null;
      return {
        kind: "reviews",
        id: section.id,
        heading,
        reviews,
        summary,
        demoMode: store.demoMode,
      };
    }
    case "NEWSLETTER": {
      const { source, ...copy } = section.settings;
      return { kind: "newsletter", id: section.id, heading, body: section.body, source, copy };
    }
    case "COLLECTION_GRID": {
      const collections = await prisma.collection.findMany({
        where: { id: { in: section.settings.collectionIds }, isActive: true },
        include: {
          heroImage: {
            select: { url: true, alt: true, width: true, height: true, resourceType: true },
          },
          _count: { select: { products: { where: { product: publishedProductWhere } } } },
        },
      });
      const order = new Map(section.settings.collectionIds.map((id, index) => [id, index]));
      const tiles = collections
        .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
        .map((collection) => ({
          name: collection.name,
          slug: collection.slug,
          description: collection.description,
          productCount: collection._count.products,
          image: toMedia(collection.heroImage, collection.name),
        }));
      return tiles.length > 0 ? { kind: "categories", id: section.id, heading, tiles } : null;
    }
    case "BANNER":
      return {
        kind: "banner",
        id: section.id,
        heading,
        body: section.body,
        cta: cta(section.ctaLabel, section.ctaHref),
        theme: section.settings.theme,
      };
  }
}

export async function getHomepage(): Promise<ResolvedSection[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(
    CACHE_TAGS.homepage,
    CACHE_TAGS.products,
    CACHE_TAGS.collections,
    CACHE_TAGS.categories,
    CACHE_TAGS.reviews,
    CACHE_TAGS.settings,
  );

  const now = new Date();
  // Draft Mode (admin preview) renders the unpublished draft instead; nothing is cached then.
  const { isEnabled: previewing } = await draftMode();
  const draft = previewing ? await getDraftValue("homepage") : null;
  const sections = draft ? await draftSections(draft, now) : await getHomepageSections(now);
  const resolved = await Promise.all(sections.map((section) => resolveSection(section, now)));
  return resolved.filter((section): section is ResolvedSection => section !== null);
}

const mediaFields = {
  url: true,
  alt: true,
  width: true,
  height: true,
  resourceType: true,
} as const;

/** Turns a homepage draft into the same shape as live rows, for preview. */
async function draftSections(draft: HomepageDocument, now: Date): Promise<HomepageSection[]> {
  const active = draft.sections.filter(
    (section) =>
      section.isActive &&
      (!section.startsAt || new Date(section.startsAt) <= now) &&
      (!section.endsAt || new Date(section.endsAt) > now),
  );
  const mediaIds = active.flatMap((section) =>
    [section.mediaAssetId, section.mobileMediaAssetId].filter((id): id is string => Boolean(id)),
  );
  const collectionIds = active
    .map((section) => section.collectionId)
    .filter((id): id is string => Boolean(id));
  const [media, collections] = await Promise.all([
    prisma.mediaAsset.findMany({
      where: { id: { in: mediaIds } },
      select: { id: true, ...mediaFields },
    }),
    prisma.collection.findMany({
      where: { id: { in: collectionIds } },
      select: { id: true, name: true, slug: true },
    }),
  ]);
  const mediaById = new Map(media.map(({ id, ...rest }) => [id, rest]));
  const collectionById = new Map(collections.map(({ id, ...rest }) => [id, rest]));
  const stamp = new Date(0);
  return active.map(
    (section, position) =>
      ({
        ...section,
        id: section.id ?? `draft-${position}`,
        position,
        startsAt: section.startsAt ? new Date(section.startsAt) : null,
        endsAt: section.endsAt ? new Date(section.endsAt) : null,
        mediaAsset: section.mediaAssetId ? (mediaById.get(section.mediaAssetId) ?? null) : null,
        mobileMediaAsset: section.mobileMediaAssetId
          ? (mediaById.get(section.mobileMediaAssetId) ?? null)
          : null,
        collection: section.collectionId
          ? (collectionById.get(section.collectionId) ?? null)
          : null,
        createdAt: stamp,
        updatedAt: stamp,
      }) as HomepageSection,
  );
}
