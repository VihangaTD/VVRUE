import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";

import { logger } from "@/lib/observability/logger";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { prisma } from "@/lib/db/prisma";
import type { ContentPage } from "@/lib/generated/prisma/client";
import { getSetting } from "@/lib/services/settings";
import { pageBlockSchema, pageContentSchema, type PageBlock } from "@/lib/validations/cms";
import { sizeGuideMeasurementsSchema } from "@/lib/validations/content";
import { SOCIAL_LABELS } from "@/lib/validations/settings";
import type { SizeGuideData } from "@/components/product/size-guide";

export type ResolvedPageBlock =
  | Extract<PageBlock, { type: "markdown" | "faq" }>
  | {
      type: "contact";
      heading: string | null;
      note: string | null;
      email: string;
      social: Array<{ label: string; href: string }>;
    }
  | { type: "sizeGuides"; heading: string | null; guides: SizeGuideData[] };

export type PublicPage = {
  slug: string;
  title: string;
  excerpt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  updatedAt: Date;
  blocks: ResolvedPageBlock[];
  /** True when showing unpublished edits (admin preview). */
  isPreview: boolean;
};

/** Blocks that fail validation are skipped (and logged) so one bad block can't break a page. */
function parseBlocks(slug: string, raw: unknown): PageBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((block, index) => {
    const parsed = pageBlockSchema.safeParse(block);
    if (parsed.success) return [parsed.data];
    logger.error(`[content] page "${slug}" block ${index} is invalid`, parsed.error.issues);
    return [];
  });
}

async function resolveBlocks(blocks: PageBlock[]): Promise<ResolvedPageBlock[]> {
  const needsContact = blocks.some((block) => block.type === "contact");
  const guideBlocks = blocks.filter((block) => block.type === "sizeGuides");
  const [store, guides] = await Promise.all([
    needsContact ? getSetting("store") : null,
    guideBlocks.length
      ? prisma.sizeGuide.findMany({
          where: guideBlocks.some((block) => block.sizeGuideIds.length === 0)
            ? {}
            : { id: { in: guideBlocks.flatMap((block) => block.sizeGuideIds) } },
          orderBy: { name: "asc" },
        })
      : [],
  ]);

  const toGuide = (row: (typeof guides)[number]): SizeGuideData[] => {
    const measurements = sizeGuideMeasurementsSchema.safeParse(row.measurements);
    if (!measurements.success) return [];
    return [
      {
        name: row.name,
        unit: row.unit,
        description: row.description,
        fitNotes: row.fitNotes,
        measurements: measurements.data,
      },
    ];
  };

  return blocks.map((block): ResolvedPageBlock => {
    switch (block.type) {
      case "markdown":
      case "faq":
        return block;
      case "contact":
        return {
          type: "contact",
          heading: block.heading,
          note: block.note,
          email: store?.supportEmail ?? "",
          social: (store?.socialLinks ?? []).map((link) => ({
            label: SOCIAL_LABELS[link.platform],
            href: link.url,
          })),
        };
      case "sizeGuides": {
        const chosen = block.sizeGuideIds.length
          ? block.sizeGuideIds.flatMap((id) => guides.filter((guide) => guide.id === id))
          : guides;
        return { type: "sizeGuides", heading: block.heading, guides: chosen.flatMap(toGuide) };
      }
    }
  });
}

async function toPublicPage(row: ContentPage, preview: boolean): Promise<PublicPage> {
  const draft = preview && row.draft ? pageContentSchema.safeParse(row.draft) : null;
  const content = draft?.success
    ? draft.data
    : {
        title: row.title,
        excerpt: row.excerpt,
        blocks: parseBlocks(row.slug, row.blocks),
        seoTitle: row.seoTitle,
        seoDescription: row.seoDescription,
      };
  return {
    slug: row.slug,
    title: content.title,
    excerpt: content.excerpt,
    seoTitle: content.seoTitle,
    seoDescription: content.seoDescription,
    updatedAt: draft?.success ? (row.draftUpdatedAt ?? row.updatedAt) : row.updatedAt,
    blocks: await resolveBlocks(content.blocks),
    isPreview: Boolean(draft?.success) || row.status !== "PUBLISHED",
  };
}

/**
 * A storefront content page. Published only, except in Draft Mode (admin
 * preview), where drafts and unpublished pages are shown.
 */
export async function getContentPage(slug: string): Promise<PublicPage | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(CACHE_TAGS.content, CACHE_TAGS.settings);
  const { isEnabled: preview } = await draftMode();
  const row = await prisma.contentPage.findFirst({
    where: preview ? { slug } : { slug, status: "PUBLISHED" },
  });
  return row ? toPublicPage(row, preview) : null;
}
