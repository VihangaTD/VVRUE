import "server-only";

import { logger } from "@/lib/observability/logger";
import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  BannerPlacement,
  HomepageSectionType,
  NavigationMenu,
} from "@/lib/generated/prisma/enums";
import {
  homepageSectionSettingsSchemas,
  type HomepageSectionSettings,
} from "@/lib/validations/content";

function activeWindow(now: Date) {
  return {
    AND: [
      { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
      { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    ],
  };
}

const mediaSelect = {
  url: true,
  alt: true,
  width: true,
  height: true,
  resourceType: true,
} satisfies Prisma.MediaAssetSelect;

type SectionRow = Prisma.HomepageSectionGetPayload<{
  include: {
    mediaAsset: { select: typeof mediaSelect };
    mobileMediaAsset: { select: typeof mediaSelect };
    collection: { select: { name: true; slug: true } };
  };
}>;

/** Discriminated union: `settings` is typed by `type`. */
export type HomepageSection = {
  [T in HomepageSectionType]: Omit<SectionRow, "type" | "settings"> & {
    type: T;
    settings: HomepageSectionSettings<T>;
  };
}[HomepageSectionType];

/**
 * Active homepage sections in display order. Sections with invalid settings
 * are skipped (and logged) so one bad edit can't take the homepage down.
 */
export async function getHomepageSections(now = new Date(), db: DbClient = prisma) {
  const rows = await db.homepageSection.findMany({
    where: { isActive: true, ...activeWindow(now) },
    orderBy: { position: "asc" },
    include: {
      mediaAsset: { select: mediaSelect },
      mobileMediaAsset: { select: mediaSelect },
      collection: { select: { name: true, slug: true } },
    },
  });

  const sections: HomepageSection[] = [];
  for (const row of rows) {
    const parsed = homepageSectionSettingsSchemas[row.type].safeParse(row.settings);
    if (!parsed.success) {
      logger.error(
        `[content] homepage section ${row.id} has invalid settings`,
        parsed.error.issues,
      );
      continue;
    }
    sections.push({ ...row, settings: parsed.data } as HomepageSection);
  }
  return sections;
}

export async function getActiveBanners(
  placement: BannerPlacement,
  now = new Date(),
  db: DbClient = prisma,
) {
  return db.banner.findMany({
    where: { placement, isActive: true, ...activeWindow(now) },
    orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
    include: { mediaAsset: { select: mediaSelect } },
  });
}

export type NavigationNode = {
  id: string;
  label: string;
  href: string;
  openInNewTab: boolean;
  children: NavigationNode[];
};

/** Active items for a menu as a tree (top level + nested children). */
export async function getNavigation(
  menu: NavigationMenu,
  db: DbClient = prisma,
): Promise<NavigationNode[]> {
  const items = await db.navigationItem.findMany({
    where: { menu, isActive: true },
    orderBy: { position: "asc" },
    select: { id: true, label: true, href: true, openInNewTab: true, parentId: true },
  });
  const nodes = new Map<string, NavigationNode>(
    items.map((item) => [
      item.id,
      {
        id: item.id,
        label: item.label,
        href: item.href,
        openInNewTab: item.openInNewTab,
        children: [],
      },
    ]),
  );
  const roots: NavigationNode[] = [];
  for (const item of items) {
    const node = nodes.get(item.id);
    if (!node) continue;
    const parent = item.parentId ? nodes.get(item.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

export async function getPublishedPage(slug: string, db: DbClient = prisma) {
  return db.contentPage.findFirst({ where: { slug, status: "PUBLISHED" } });
}

export async function listPublishedPages(db: DbClient = prisma) {
  return db.contentPage.findMany({
    where: { status: "PUBLISHED" },
    orderBy: { title: "asc" },
    select: { slug: true, title: true, updatedAt: true },
  });
}

// -----------------------------------------------------------------------------
// Media library
// -----------------------------------------------------------------------------

export type MediaAssetInput = Pick<
  Prisma.MediaAssetUncheckedCreateInput,
  | "provider"
  | "storageKey"
  | "url"
  | "resourceType"
  | "format"
  | "width"
  | "height"
  | "bytes"
  | "durationSeconds"
  | "alt"
  | "folder"
  | "uploadedById"
>;

/** Registers an uploaded asset; re-registering the same storage key updates it. */
export async function upsertMediaAsset(input: MediaAssetInput, db: DbClient = prisma) {
  return db.mediaAsset.upsert({
    where: { provider_storageKey: { provider: input.provider, storageKey: input.storageKey } },
    create: input,
    update: input,
  });
}

export async function listMediaAssets(
  { folder, page = 1, pageSize = 48 }: { folder?: string; page?: number; pageSize?: number } = {},
  db: DbClient = prisma,
) {
  const where = folder ? { folder } : {};
  const [total, items] = await Promise.all([
    db.mediaAsset.count({ where }),
    db.mediaAsset.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { _count: { select: { productImages: true } } },
    }),
  ]);
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}
