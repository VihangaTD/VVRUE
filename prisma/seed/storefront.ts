/**
 * DEMONSTRATION CONTENT ONLY — homepage sections, announcements, menus,
 * content pages, and category imagery for the demo store.
 *
 * Idempotent: replaces homepage sections, announcement banners, and the
 * listed menus; upserts pages and media by key. Products, orders, and
 * customers are never touched. Used by the seed and `pnpm demo:sync-content`.
 */
import type { DbClient } from "../../lib/db/types";
import type { HomepageSectionType } from "../../lib/generated/prisma/enums";
import { Prisma } from "../../lib/generated/prisma/client";
import { homepageSectionSettingsSchemas } from "../../lib/validations/content";
import { DEMO_NAVIGATION, DEMO_PAGES } from "./content";
import { EDITORIAL_IMAGES } from "./data";
import { syncNavigation } from "./navigation";
import { BRAND } from "../../lib/brand";

async function editorialAsset(
  db: DbClient,
  image: { key: string; width: number; height: number },
  alt: string,
) {
  return db.mediaAsset.upsert({
    where: { provider_storageKey: { provider: "LOCAL", storageKey: image.key } },
    create: {
      provider: "LOCAL",
      storageKey: image.key,
      url: `/${image.key}`,
      format: "jpg",
      width: image.width,
      height: image.height,
      alt,
      folder: "demo",
    },
    update: { url: `/${image.key}`, width: image.width, height: image.height, alt },
  });
}

type SectionInput = Omit<Prisma.HomepageSectionUncheckedCreateInput, "type" | "settings"> & {
  type: HomepageSectionType;
  settings: Record<string, unknown>;
};

export async function syncDemoStorefront(db: DbClient) {
  const now = new Date();
  const media = {
    heroDesktop: await editorialAsset(
      db,
      EDITORIAL_IMAGES.heroDesktop,
      "Archive pullover hoodie and pigment tee in low light (demo illustration)",
    ),
    heroMobile: await editorialAsset(
      db,
      EDITORIAL_IMAGES.heroMobile,
      "Archive pullover hoodie and pigment tee in low light (demo illustration)",
    ),
    tees: await editorialAsset(
      db,
      EDITORIAL_IMAGES.categoryTees,
      "Three heavyweight tees on a rail (demo illustration)",
    ),
    hoodies: await editorialAsset(
      db,
      EDITORIAL_IMAGES.categoryHoodies,
      "Two washed hoodies on a rail (demo illustration)",
    ),
    story: await editorialAsset(
      db,
      EDITORIAL_IMAGES.story,
      "The Washed Series hanging on a rail (demo illustration)",
    ),
    philosophy: await editorialAsset(
      db,
      EDITORIAL_IMAGES.philosophy,
      `Close-up of knit fabric and a woven ${BRAND.name} label (demo illustration)`,
    ),
  };

  // Category URLs moved to /collections/t-shirts in the catalog stage.
  const legacyTees = await db.productCategory.findUnique({ where: { slug: "tees" } });
  if (legacyTees && !(await db.productCategory.findUnique({ where: { slug: "t-shirts" } }))) {
    await db.productCategory.update({ where: { id: legacyTees.id }, data: { slug: "t-shirts" } });
  }

  await db.productCategory.updateMany({
    where: { slug: "t-shirts" },
    data: { imageId: media.tees.id },
  });
  await db.productCategory.updateMany({
    where: { slug: "hoodies" },
    data: { imageId: media.hoodies.id },
  });

  const washed = await db.collection.findUnique({ where: { slug: "washed-series" } });
  const sale = await db.promotionCampaign.findUnique({ where: { slug: "autumn-archive-sale" } });

  const sections: SectionInput[] = [
    {
      type: "HERO",
      label: "Hero — Worn different",
      heading: "Worn different.",
      subheading: "Vintage spirit. Modern uniform.",
      ctaLabel: "Shop T-Shirts",
      ctaHref: "/collections/t-shirts",
      mediaAssetId: media.heroDesktop.id,
      mobileMediaAssetId: media.heroMobile.id,
      settings: {
        align: "left",
        theme: "dark",
        overlay: 30,
        eyebrow: "Archive Drop 01 — out now",
        secondaryCta: { label: "Shop Hoodies", href: "/collections/hoodies" },
      },
    },
    {
      type: "MARQUEE",
      label: "Brand marquee",
      settings: {
        items: [BRAND.name, "Vintage redefined", "Made to fade", "Built to last"],
        speedSeconds: 45,
        rows: 2,
      },
    },
    {
      type: "FEATURED_PRODUCTS",
      label: "Latest drop",
      heading: "Latest drop",
      subheading: "Fresh off the rail",
      ctaLabel: "All new drops",
      ctaHref: "/new-arrivals",
      settings: { source: "newest", limit: 8, layout: "rail" },
    },
    {
      type: "CATEGORY_GRID",
      label: "Shop by category",
      heading: "Shop by category",
      settings: { categorySlugs: ["t-shirts", "hoodies"] },
    },
    {
      type: "FEATURED_PRODUCTS",
      label: "Best sellers",
      heading: "Best sellers",
      subheading: "Ranked by what actually sells",
      ctaLabel: "Shop best sellers",
      ctaHref: "/best-sellers",
      settings: {
        source: "best-sellers",
        limit: 4,
        layout: "grid",
        windowDays: 90,
        fallback: "flagged",
      },
    },
    {
      type: "COLLECTION_SPOTLIGHT",
      label: "Collection story — The Washed Series",
      heading: "The Washed Series",
      subheading: "Pigment · Acid · Stone",
      body: "Every piece in the series is dyed and washed after it's sewn. Pigment settles into seams, acid bleaches in uneven blooms, and stone tumbling softens the hand until no two garments come out the same. They keep changing the more you wear them.",
      ctaLabel: "Explore the series",
      ctaHref: "/collections/washed-series",
      collectionId: washed?.id,
      mediaAssetId: media.story.id,
      settings: { limit: 4, theme: "dark" },
    },
    {
      type: "FEATURED_PRODUCTS",
      label: "Sale",
      heading: "On sale",
      subheading: "Reduced, never rushed",
      ctaLabel: "Shop the sale",
      ctaHref: "/sale",
      settings: { source: "sale", limit: 8, layout: "rail" },
    },
    {
      type: "EDITORIAL",
      label: "Brand philosophy",
      heading: "Made to fade.",
      body: `${BRAND.name} makes fewer things, heavier. We cut oversized tees and hoodies from dense cotton, then dye and wash every piece so it arrives feeling like something you've owned for years. Then we let time finish the job.`,
      ctaLabel: `About ${BRAND.name}`,
      ctaHref: "/pages/about",
      mediaAssetId: media.philosophy.id,
      settings: {
        layout: "statement",
        theme: "light",
        points: [
          {
            title: "Fabric",
            body: "240–480 gsm cotton jersey and fleece that holds its shape and softens with wear.",
          },
          {
            title: "Finish",
            body: "Garment-dyed, pigment, acid, and enzyme washes for colour with depth from day one.",
          },
          {
            title: "Fit",
            body: "Dropped shoulders, boxy bodies, and cropped lengths drawn from 90s archive pieces.",
          },
        ],
      },
    },
    {
      type: "REVIEWS",
      label: "Customer reviews",
      heading: "Worn & reviewed",
      settings: { limit: 6, minRating: 1 },
    },
    {
      type: "NEWSLETTER",
      label: "Newsletter",
      heading: "Join the underground",
      body: "First access to drops and restocks. A couple of emails a month, never more.",
      settings: { source: "homepage" },
    },
  ];

  await db.homepageSection.deleteMany({});
  for (const [position, section] of sections.entries()) {
    // Validate against the same schemas the storefront uses.
    const settings = homepageSectionSettingsSchemas[section.type].parse(
      section.settings,
    ) as Prisma.InputJsonValue;
    await db.homepageSection.create({ data: { ...section, settings, position } });
  }

  await db.banner.deleteMany({ where: { placement: "ANNOUNCEMENT_BAR" } });
  await db.banner.createMany({
    data: [
      {
        placement: "ANNOUNCEMENT_BAR",
        message: "Free standard shipping on orders over $150",
        linkLabel: "Details",
        linkHref: "/pages/shipping",
        priority: 40,
      },
      ...(sale
        ? [
            {
              placement: "ANNOUNCEMENT_BAR" as const,
              message: "Autumn Archive Sale — 20% off selected pieces",
              linkLabel: "Shop the sale",
              linkHref: "/sale",
              campaignId: sale.id,
              priority: 30,
              startsAt: sale.startsAt,
              endsAt: sale.endsAt,
            },
          ]
        : []),
      {
        placement: "ANNOUNCEMENT_BAR",
        message: "New collection: Archive Drop 01 is live",
        linkLabel: "Explore",
        linkHref: "/collections/archive-drop-01",
        priority: 20,
      },
      {
        placement: "ANNOUNCEMENT_BAR",
        message: "Demo store — orders are not fulfilled",
        priority: 10,
        startsAt: null,
        endsAt: null,
      },
    ],
  });

  await syncNavigation(db, DEMO_NAVIGATION);

  for (const page of DEMO_PAGES) {
    await db.contentPage.upsert({
      where: { slug: page.slug },
      create: {
        ...page,
        blocks: page.blocks as Prisma.InputJsonValue,
        status: "PUBLISHED",
        seoTitle: page.title,
        seoDescription: page.excerpt,
        publishedAt: now,
      },
      update: {
        title: page.title,
        excerpt: page.excerpt,
        blocks: page.blocks as Prisma.InputJsonValue,
        draft: Prisma.DbNull,
        seoDescription: page.excerpt,
      },
    });
  }

  return { sections: sections.length };
}
