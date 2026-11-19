import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient, TransactionClient } from "@/lib/db/types";
import { Prisma } from "@/lib/generated/prisma/client";
import type { NavigationMenu } from "@/lib/generated/prisma/enums";
import { DomainError } from "@/lib/services/errors";
import {
  CONTENT_DOCUMENTS,
  FOOTER_DEFAULTS,
  NAVIGATION_MENUS,
  type AnnouncementsDocument,
  type ContentDocumentKey,
  type ContentDocumentValue,
  type FooterDocument,
  type HomepageDocument,
  type HomepageSectionData,
  type NavigationDocument,
} from "@/lib/validations/cms";
import { homepageSectionSettingsSchemas } from "@/lib/validations/content";

/**
 * Draft → publish workflow for site-wide content documents.
 *
 * - The live storefront keeps reading the published tables (HomepageSection,
 *   NavigationItem, Banner) or `ContentDocument.published` for copy-only docs.
 * - Drafts are validated JSON stored on `ContentDocument.draft`. They're only
 *   rendered for admins in Draft Mode (preview).
 * - Publishing re-validates, checks references, applies the draft in one
 *   transaction, records a revision, and clears the draft. A stale publish
 *   (someone saved after you) is refused instead of overwriting their work.
 */

type Adapter<K extends ContentDocumentKey> = {
  /** Current published value, read from the live tables. */
  load: (db: DbClient) => Promise<ContentDocumentValue<K>>;
  /** Writes a validated value to the live tables. Returns nothing for JSON-backed docs. */
  apply?: (tx: TransactionClient, value: ContentDocumentValue<K>) => Promise<void>;
  /** Field-level reference problems (missing media, deleted collections…). */
  check?: (db: DbClient, value: ContentDocumentValue<K>) => Promise<Record<string, string>>;
};

const iso = (date: Date | null) => (date ? date.toISOString() : null);
const toDate = (value: string | null) => (value ? new Date(value) : null);

// -----------------------------------------------------------------------------
// Homepage
// -----------------------------------------------------------------------------

async function loadHomepage(db: DbClient): Promise<HomepageDocument> {
  const rows = await db.homepageSection.findMany({ orderBy: { position: "asc" } });
  return {
    sections: rows.map((row) => {
      const settings = homepageSectionSettingsSchemas[row.type].safeParse(row.settings);
      return {
        id: row.id,
        type: row.type,
        label: row.label,
        isActive: row.isActive,
        heading: row.heading,
        subheading: row.subheading,
        body: row.body,
        ctaLabel: row.ctaLabel,
        ctaHref: row.ctaHref,
        mediaAssetId: row.mediaAssetId,
        mobileMediaAssetId: row.mobileMediaAssetId,
        collectionId: row.collectionId,
        startsAt: iso(row.startsAt),
        endsAt: iso(row.endsAt),
        settings: settings.success ? settings.data : row.settings,
      } as HomepageSectionData;
    }),
  };
}

function sectionColumns(section: HomepageSectionData, position: number) {
  return {
    type: section.type,
    label: section.label,
    isActive: section.isActive,
    heading: section.heading,
    subheading: section.subheading,
    body: section.body,
    ctaLabel: section.ctaLabel,
    ctaHref: section.ctaHref,
    mediaAssetId: section.mediaAssetId,
    mobileMediaAssetId: section.mobileMediaAssetId,
    collectionId: section.collectionId,
    startsAt: toDate(section.startsAt),
    endsAt: toDate(section.endsAt),
    settings: section.settings as Prisma.InputJsonValue,
    position,
  };
}

async function applyHomepage(tx: TransactionClient, value: HomepageDocument) {
  const existing = new Set(
    (await tx.homepageSection.findMany({ select: { id: true } })).map((row) => row.id),
  );
  const kept = new Set<string>();
  for (const [position, section] of value.sections.entries()) {
    if (section.id && existing.has(section.id)) {
      await tx.homepageSection.update({
        where: { id: section.id },
        data: sectionColumns(section, position),
      });
      kept.add(section.id);
    } else {
      await tx.homepageSection.create({ data: sectionColumns(section, position) });
    }
  }
  const removed = [...existing].filter((id) => !kept.has(id));
  if (removed.length) await tx.homepageSection.deleteMany({ where: { id: { in: removed } } });
}

async function checkHomepage(db: DbClient, value: HomepageDocument) {
  const errors: Record<string, string> = {};
  const mediaIds = new Set<string>();
  const collectionIds = new Set<string>();
  const productIds = new Set<string>();
  const collectionSlugs = new Set<string>();
  const categorySlugs = new Set<string>();
  for (const section of value.sections) {
    if (section.mediaAssetId) mediaIds.add(section.mediaAssetId);
    if (section.mobileMediaAssetId) mediaIds.add(section.mobileMediaAssetId);
    if (section.collectionId) collectionIds.add(section.collectionId);
    if (section.type === "COLLECTION_GRID")
      section.settings.collectionIds.forEach((id) => collectionIds.add(id));
    if (section.type === "FEATURED_PRODUCTS") {
      section.settings.productIds.forEach((id) => productIds.add(id));
      if (section.settings.collectionSlug) collectionSlugs.add(section.settings.collectionSlug);
    }
    if (section.type === "CATEGORY_GRID")
      section.settings.categorySlugs.forEach((slug) => categorySlugs.add(slug));
  }

  const [media, collections, products, slugCollections, categories] = await Promise.all([
    db.mediaAsset.findMany({
      where: { id: { in: [...mediaIds] } },
      select: { id: true, status: true },
    }),
    db.collection.findMany({ where: { id: { in: [...collectionIds] } }, select: { id: true } }),
    db.product.findMany({
      where: { id: { in: [...productIds] }, status: { not: "ARCHIVED" } },
      select: { id: true },
    }),
    db.collection.findMany({
      where: { slug: { in: [...collectionSlugs] } },
      select: { slug: true },
    }),
    db.productCategory.findMany({
      where: { slug: { in: [...categorySlugs] } },
      select: { slug: true },
    }),
  ]);
  const mediaStatus = new Map(media.map((row) => [row.id, row.status]));
  const has = (rows: Array<{ id: string }>) => new Set(rows.map((row) => row.id));
  const knownCollections = has(collections);
  const knownProducts = has(products);
  const knownSlugs = new Set(slugCollections.map((row) => row.slug));
  const knownCategories = new Set(categories.map((row) => row.slug));

  value.sections.forEach((section, index) => {
    const at = (field: string) => `sections.${index}.${field}`;
    for (const field of ["mediaAssetId", "mobileMediaAssetId"] as const) {
      const id = section[field];
      if (!id) continue;
      const status = mediaStatus.get(id);
      if (!status) errors[at(field)] = "That file no longer exists";
      else if (status === "ARCHIVED") errors[at(field)] = "That file is archived";
    }
    if (section.collectionId && !knownCollections.has(section.collectionId)) {
      errors[at("collectionId")] = "That collection no longer exists";
    }
    if (section.type === "COLLECTION_GRID") {
      const missing = section.settings.collectionIds.filter((id) => !knownCollections.has(id));
      if (missing.length) errors[at("settings.collectionIds")] = "A chosen collection was deleted";
    }
    if (section.type === "FEATURED_PRODUCTS") {
      if (section.settings.productIds.some((id) => !knownProducts.has(id))) {
        errors[at("settings.productIds")] = "A chosen product was archived or deleted";
      }
      if (section.settings.collectionSlug && !knownSlugs.has(section.settings.collectionSlug)) {
        errors[at("settings.collectionSlug")] = "That collection no longer exists";
      }
    }
    if (section.type === "CATEGORY_GRID") {
      if (section.settings.categorySlugs.some((slug) => !knownCategories.has(slug))) {
        errors[at("settings.categorySlugs")] = "A chosen category no longer exists";
      }
    }
  });
  return errors;
}

// -----------------------------------------------------------------------------
// Navigation
// -----------------------------------------------------------------------------

async function loadNavigation(db: DbClient): Promise<NavigationDocument> {
  const items = await db.navigationItem.findMany({
    where: { menu: { in: Object.values(NAVIGATION_MENUS) } },
    orderBy: { position: "asc" },
  });
  const link = (item: (typeof items)[number]) => ({
    label: item.label,
    href: item.href,
    openInNewTab: item.openInNewTab,
    isActive: item.isActive,
  });
  const roots = (menu: string) => items.filter((item) => item.menu === menu && !item.parentId);
  return {
    header: roots("HEADER").map((item) => ({
      ...link(item),
      children: items.filter((child) => child.parentId === item.id).map(link),
    })),
    footerShop: roots("FOOTER_SHOP").map(link),
    footerHelp: roots("FOOTER_HELP").map(link),
    footerCompany: roots("FOOTER_COMPANY").map(link),
  };
}

type NavLink = NavigationDocument["footerShop"][number];

async function applyNavigation(tx: TransactionClient, value: NavigationDocument) {
  await tx.navigationItem.deleteMany({ where: { menu: { in: Object.values(NAVIGATION_MENUS) } } });
  const menus: Array<[NavigationMenu, ReadonlyArray<NavLink & { children?: NavLink[] }>]> = [
    [NAVIGATION_MENUS.header, value.header],
    [NAVIGATION_MENUS.footerShop, value.footerShop],
    [NAVIGATION_MENUS.footerHelp, value.footerHelp],
    [NAVIGATION_MENUS.footerCompany, value.footerCompany],
  ];
  for (const [menu, items] of menus) {
    for (const [position, item] of items.entries()) {
      const parent = await tx.navigationItem.create({
        data: {
          menu,
          label: item.label,
          href: item.href,
          openInNewTab: item.openInNewTab,
          isActive: item.isActive,
          position,
        },
      });
      const children = item.children ?? [];
      if (children.length) {
        await tx.navigationItem.createMany({
          data: children.map((child, childPosition) => ({
            menu,
            parentId: parent.id,
            label: child.label,
            href: child.href,
            openInNewTab: child.openInNewTab,
            isActive: child.isActive,
            position: childPosition,
          })),
        });
      }
    }
  }
}

// -----------------------------------------------------------------------------
// Announcement bar
// -----------------------------------------------------------------------------

async function loadAnnouncements(db: DbClient): Promise<AnnouncementsDocument> {
  const rows = await db.banner.findMany({
    where: { placement: "ANNOUNCEMENT_BAR" },
    orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
  });
  return {
    items: rows.map((row) => ({
      id: row.id,
      message: row.message,
      linkLabel: row.linkLabel,
      linkHref: row.linkHref,
      isActive: row.isActive,
      startsAt: iso(row.startsAt),
      endsAt: iso(row.endsAt),
    })),
  };
}

async function applyAnnouncements(tx: TransactionClient, value: AnnouncementsDocument) {
  const existing = new Set(
    (
      await tx.banner.findMany({ where: { placement: "ANNOUNCEMENT_BAR" }, select: { id: true } })
    ).map((row) => row.id),
  );
  const kept = new Set<string>();
  for (const [index, item] of value.items.entries()) {
    const data = {
      placement: "ANNOUNCEMENT_BAR" as const,
      message: item.message,
      linkLabel: item.linkLabel,
      linkHref: item.linkHref,
      isActive: item.isActive,
      startsAt: toDate(item.startsAt),
      endsAt: toDate(item.endsAt),
      // First in the list shows first.
      priority: value.items.length - index,
    };
    if (item.id && existing.has(item.id)) {
      await tx.banner.update({ where: { id: item.id }, data });
      kept.add(item.id);
    } else {
      await tx.banner.create({ data });
    }
  }
  const removed = [...existing].filter((id) => !kept.has(id));
  if (removed.length) await tx.banner.deleteMany({ where: { id: { in: removed } } });
}

// -----------------------------------------------------------------------------
// Registry
// -----------------------------------------------------------------------------

async function loadFooter(db: DbClient): Promise<FooterDocument> {
  const row = await db.contentDocument.findUnique({
    where: { key: "footer" },
    select: { published: true },
  });
  const parsed = CONTENT_DOCUMENTS.footer.schema.safeParse(row?.published);
  return parsed.success ? parsed.data : FOOTER_DEFAULTS;
}

const ADAPTERS: { [K in ContentDocumentKey]: Adapter<K> } = {
  homepage: { load: loadHomepage, apply: applyHomepage, check: checkHomepage },
  navigation: { load: loadNavigation, apply: applyNavigation },
  announcements: { load: loadAnnouncements, apply: applyAnnouncements },
  footer: { load: loadFooter },
};

function parse<K extends ContentDocumentKey>(key: K, value: unknown): ContentDocumentValue<K> {
  return CONTENT_DOCUMENTS[key].schema.parse(value) as ContentDocumentValue<K>;
}

/** Stable JSON for "has anything changed?" comparisons. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : inner,
  );
}

async function assertReferences<K extends ContentDocumentKey>(
  key: K,
  value: ContentDocumentValue<K>,
  db: DbClient,
) {
  const check = ADAPTERS[key].check;
  if (!check) return;
  const errors = await check(db, value);
  const [field, message] = Object.entries(errors)[0] ?? [];
  if (field && message) {
    throw new DomainError("VALIDATION", message, { field, fieldErrors: errors });
  }
}

export type DocumentState<K extends ContentDocumentKey> = {
  key: K;
  /** What the editor should show: the draft when there is one, else the published value. */
  value: ContentDocumentValue<K>;
  published: ContentDocumentValue<K>;
  hasDraft: boolean;
  draftUpdatedAt: string | null;
  draftUpdatedBy: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  version: number;
};

export async function getDocumentState<K extends ContentDocumentKey>(
  key: K,
  db: DbClient = prisma,
): Promise<DocumentState<K>> {
  const [row, published] = await Promise.all([
    db.contentDocument.findUnique({
      where: { key },
      include: {
        draftUpdatedBy: { select: { name: true } },
        publishedBy: { select: { name: true } },
      },
    }),
    ADAPTERS[key].load(db),
  ]);
  // An unparseable draft (e.g. after a schema change) is shown as published instead of crashing.
  const draft = row?.draft ? CONTENT_DOCUMENTS[key].schema.safeParse(row.draft) : null;
  return {
    key,
    value: draft?.success ? (draft.data as ContentDocumentValue<K>) : published,
    published,
    hasDraft: Boolean(draft?.success),
    draftUpdatedAt: iso(row?.draftUpdatedAt ?? null),
    draftUpdatedBy: row?.draftUpdatedBy?.name ?? null,
    publishedAt: iso(row?.publishedAt ?? null),
    publishedBy: row?.publishedBy?.name ?? null,
    version: row?.version ?? 0,
  };
}

/** Summary for the content overview: one line per document. */
export async function listDocumentStates(db: DbClient = prisma) {
  const rows = await db.contentDocument.findMany({
    include: {
      draftUpdatedBy: { select: { name: true } },
      publishedBy: { select: { name: true } },
    },
  });
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return (Object.keys(CONTENT_DOCUMENTS) as ContentDocumentKey[]).map((key) => {
    const row = byKey.get(key);
    return {
      key,
      label: CONTENT_DOCUMENTS[key].label,
      hasDraft: Boolean(row?.draft),
      draftUpdatedAt: iso(row?.draftUpdatedAt ?? null),
      draftUpdatedBy: row?.draftUpdatedBy?.name ?? null,
      publishedAt: iso(row?.publishedAt ?? null),
      publishedBy: row?.publishedBy?.name ?? null,
      version: row?.version ?? 0,
    };
  });
}

/**
 * Saves the editor's value as the draft. `baseDraftUpdatedAt` is the draft
 * timestamp the editor loaded (null when it started from the published
 * version); a mismatch means someone else saved meanwhile.
 * Saving a value identical to what's published clears the draft.
 */
export async function saveDocumentDraft<K extends ContentDocumentKey>(
  key: K,
  rawValue: unknown,
  {
    adminUserId,
    baseDraftUpdatedAt,
  }: { adminUserId: string | null; baseDraftUpdatedAt: string | null },
  db: DbClient = prisma,
) {
  const value = parse(key, rawValue);
  await assertReferences(key, value, db);

  const current = await db.contentDocument.findUnique({
    where: { key },
    select: { draftUpdatedAt: true },
  });
  if (iso(current?.draftUpdatedAt ?? null) !== baseDraftUpdatedAt) {
    throw new DomainError(
      "CONFLICT",
      "Someone else saved changes to this draft since you opened it. Reload to see them.",
    );
  }

  const published = await ADAPTERS[key].load(db);
  const unchanged = canonical(value) === canonical(published);
  const now = new Date();
  await db.contentDocument.upsert({
    where: { key },
    create: {
      key,
      draft: unchanged ? Prisma.DbNull : (value as Prisma.InputJsonValue),
      draftUpdatedAt: unchanged ? null : now,
      draftUpdatedById: unchanged ? null : adminUserId,
    },
    update: {
      draft: unchanged ? Prisma.DbNull : (value as Prisma.InputJsonValue),
      draftUpdatedAt: unchanged ? null : now,
      draftUpdatedById: unchanged ? null : adminUserId,
    },
  });
  return { hasDraft: !unchanged, draftUpdatedAt: unchanged ? null : now.toISOString() };
}

export async function discardDocumentDraft(key: ContentDocumentKey, db: DbClient = prisma) {
  const result = await db.contentDocument.updateMany({
    where: { key, draft: { not: Prisma.AnyNull } },
    data: { draft: Prisma.DbNull, draftUpdatedAt: null, draftUpdatedById: null },
  });
  return { discarded: result.count > 0 };
}

/**
 * Publishes the current draft. `draftUpdatedAt` must match the draft the admin
 * reviewed; otherwise the publish is refused so nobody publishes unseen edits.
 */
export async function publishDocument<K extends ContentDocumentKey>(
  key: K,
  { adminUserId, draftUpdatedAt }: { adminUserId: string | null; draftUpdatedAt: string },
  db: typeof prisma = prisma,
) {
  return db.$transaction(
    async (tx) => {
      // Serialise publishes of the same document.
      await tx.$queryRaw`SELECT "key" FROM "ContentDocument" WHERE "key" = ${key} FOR UPDATE`;
      const row = await tx.contentDocument.findUnique({ where: { key } });
      if (!row?.draft) throw new DomainError("CONFLICT", "There are no unpublished changes.");
      if (iso(row.draftUpdatedAt) !== draftUpdatedAt) {
        throw new DomainError(
          "CONFLICT",
          "The draft changed since you last saved it. Review the latest version before publishing.",
        );
      }
      const value = parse(key, row.draft);
      await assertReferences(key, value, tx);

      const adapter = ADAPTERS[key];
      let version = row.version;
      // Keep the original state as revision 1 so the first publish can be rolled back.
      if (version === 0) {
        version += 1;
        await tx.contentRevision.create({
          data: {
            documentKey: key,
            version,
            snapshot: (await adapter.load(tx)) as Prisma.InputJsonValue,
            publishedById: null,
          },
        });
      }
      if (adapter.apply) await adapter.apply(tx, value);
      const snapshot = adapter.apply ? await adapter.load(tx) : value;
      version += 1;
      await tx.contentRevision.create({
        data: {
          documentKey: key,
          version,
          snapshot: snapshot as Prisma.InputJsonValue,
          publishedById: adminUserId,
        },
      });
      const now = new Date();
      await tx.contentDocument.update({
        where: { key },
        data: {
          draft: Prisma.DbNull,
          draftUpdatedAt: null,
          draftUpdatedById: null,
          published: adapter.apply ? undefined : (value as Prisma.InputJsonValue),
          publishedAt: now,
          publishedById: adminUserId,
          version,
        },
      });
      return { version, publishedAt: now.toISOString() };
    },
    { timeout: 30_000 },
  );
}

export async function listRevisions(key: ContentDocumentKey, db: DbClient = prisma) {
  const rows = await db.contentRevision.findMany({
    where: { documentKey: key },
    orderBy: { version: "desc" },
    take: 25,
    select: {
      version: true,
      createdAt: true,
      publishedBy: { select: { name: true } },
    },
  });
  return rows.map((row) => ({
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    publishedBy: row.publishedBy?.name ?? null,
  }));
}

/** Loads an earlier published version into the draft (it still has to be published). */
export async function restoreRevision<K extends ContentDocumentKey>(
  key: K,
  version: number,
  { adminUserId }: { adminUserId: string | null },
  db: DbClient = prisma,
) {
  const revision = await db.contentRevision.findUnique({
    where: { documentKey_version: { documentKey: key, version } },
  });
  if (!revision) throw new DomainError("NOT_FOUND", "That version no longer exists.");
  const parsed = CONTENT_DOCUMENTS[key].schema.safeParse(revision.snapshot);
  if (!parsed.success) {
    throw new DomainError("CONFLICT", "That version can't be restored with the current editor.");
  }
  const now = new Date();
  await db.contentDocument.update({
    where: { key },
    data: {
      draft: parsed.data as Prisma.InputJsonValue,
      draftUpdatedAt: now,
      draftUpdatedById: adminUserId,
    },
  });
  return { draftUpdatedAt: now.toISOString(), value: parsed.data as ContentDocumentValue<K> };
}

/** The pending draft, for Draft Mode previews only. Null when there's nothing pending. */
export async function getDraftValue<K extends ContentDocumentKey>(
  key: K,
  db: DbClient = prisma,
): Promise<ContentDocumentValue<K> | null> {
  const row = await db.contentDocument.findUnique({ where: { key }, select: { draft: true } });
  if (!row?.draft) return null;
  const parsed = CONTENT_DOCUMENTS[key].schema.safeParse(row.draft);
  return parsed.success ? (parsed.data as ContentDocumentValue<K>) : null;
}

/** Published footer copy (storefront). */
export const getPublishedFooter = loadFooter;
