import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import { Prisma } from "@/lib/generated/prisma/client";
import { DomainError, isUniqueConstraintError } from "@/lib/services/errors";
import {
  pageBlockSchema,
  pageContentSchema,
  STANDARD_PAGES,
  type PageBlock,
  type PageContent,
} from "@/lib/validations/cms";

/**
 * Content pages (About, FAQs, Shipping…). Live fields are what the storefront
 * shows; edits are saved to `draft` and copied over on publish, so a page
 * being edited stays as it was until the change is published.
 */

const STANDARD_SLUGS = new Set(STANDARD_PAGES.map((page) => page.slug));
const iso = (date: Date | null) => (date ? date.toISOString() : null);

function liveContent(row: {
  slug: string;
  title: string;
  excerpt: string | null;
  blocks: Prisma.JsonValue;
  seoTitle: string | null;
  seoDescription: string | null;
}): PageContent {
  const blocks = Array.isArray(row.blocks)
    ? row.blocks.flatMap((block) => {
        const parsed = pageBlockSchema.safeParse(block);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  return {
    title: row.title,
    excerpt: row.excerpt,
    blocks,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
  };
}

export async function listContentPages(db: DbClient = prisma) {
  const rows = await db.contentPage.findMany({
    orderBy: { title: "asc" },
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      draftUpdatedAt: true,
      publishedAt: true,
      updatedAt: true,
    },
  });
  const existing = new Set(rows.map((row) => row.slug));
  return {
    pages: rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      status: row.status,
      hasDraft: row.draftUpdatedAt !== null,
      standard: STANDARD_SLUGS.has(row.slug),
      publishedAt: iso(row.publishedAt),
      updatedAt: row.updatedAt.toISOString(),
    })),
    /** Standard pages that don't exist yet (can be created from a template). */
    missing: STANDARD_PAGES.filter((page) => !existing.has(page.slug)).map((page) => ({
      slug: page.slug,
      title: page.title,
    })),
  };
}

export async function getPageForEditor(id: string, db: DbClient = prisma) {
  const row = await db.contentPage.findUnique({ where: { id } });
  if (!row) return null;
  const draft = row.draft ? pageContentSchema.safeParse(row.draft) : null;
  return {
    id: row.id,
    slug: row.slug,
    status: row.status,
    standard: STANDARD_SLUGS.has(row.slug),
    hasDraft: Boolean(draft?.success),
    draftUpdatedAt: iso(row.draftUpdatedAt),
    publishedAt: iso(row.publishedAt),
    values: draft?.success ? draft.data : liveContent(row),
  };
}

async function assertSizeGuides(blocks: PageBlock[], db: DbClient) {
  const ids = blocks.flatMap((block) => (block.type === "sizeGuides" ? block.sizeGuideIds : []));
  if (!ids.length) return;
  const found = await db.sizeGuide.count({ where: { id: { in: ids } } });
  if (found !== new Set(ids).size) {
    const index = blocks.findIndex((block) => block.type === "sizeGuides");
    throw new DomainError("VALIDATION", "A chosen size guide no longer exists", {
      field: `blocks.${index}.sizeGuideIds`,
    });
  }
}

/** Creates a page as an unpublished draft (from the standard template when there is one). */
export async function createContentPage(
  { title, slug }: { title: string; slug: string },
  db: DbClient = prisma,
) {
  const template = STANDARD_PAGES.find((page) => page.slug === slug);
  try {
    return await db.contentPage.create({
      data: {
        slug,
        title,
        status: "DRAFT",
        blocks: (template?.blocks ?? [
          { type: "markdown", body: "Write this page." },
        ]) as Prisma.InputJsonValue,
      },
      select: { id: true, slug: true, title: true },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new DomainError("VALIDATION", "A page already uses that URL", { field: "slug" });
    }
    throw error;
  }
}

/** Saves edits as the page's draft. Saving what's already live clears the draft. */
export async function savePageDraft(
  id: string,
  rawValue: unknown,
  { baseDraftUpdatedAt }: { baseDraftUpdatedAt: string | null },
  db: DbClient = prisma,
) {
  const value = pageContentSchema.parse(rawValue);
  await assertSizeGuides(value.blocks, db);
  const row = await db.contentPage.findUnique({ where: { id } });
  if (!row) throw new DomainError("NOT_FOUND", "Page not found");
  if (iso(row.draftUpdatedAt) !== baseDraftUpdatedAt) {
    throw new DomainError(
      "CONFLICT",
      "Someone else saved changes to this page since you opened it. Reload to see them.",
    );
  }
  const unchanged = JSON.stringify(value) === JSON.stringify(liveContent(row));
  const now = new Date();
  await db.contentPage.update({
    where: { id },
    data: {
      draft: unchanged ? Prisma.DbNull : (value as Prisma.InputJsonValue),
      draftUpdatedAt: unchanged ? null : now,
    },
  });
  return { slug: row.slug, hasDraft: !unchanged, draftUpdatedAt: unchanged ? null : iso(now) };
}

/**
 * Publishes the page: copies the draft (if any) to the live fields and makes
 * it visible. `draftUpdatedAt` must match the draft the admin reviewed.
 */
export async function publishContentPage(
  id: string,
  { draftUpdatedAt }: { draftUpdatedAt: string | null },
  db: DbClient = prisma,
) {
  const row = await db.contentPage.findUnique({ where: { id } });
  if (!row) throw new DomainError("NOT_FOUND", "Page not found");
  if (iso(row.draftUpdatedAt) !== draftUpdatedAt) {
    throw new DomainError(
      "CONFLICT",
      "The page changed since you last saved it. Review the latest version before publishing.",
    );
  }
  const content = row.draft ? pageContentSchema.parse(row.draft) : liveContent(row);
  pageContentSchema.parse(content);
  await assertSizeGuides(content.blocks, db);
  const now = new Date();
  const updated = await db.contentPage.update({
    where: { id },
    data: {
      title: content.title,
      excerpt: content.excerpt,
      blocks: content.blocks as Prisma.InputJsonValue,
      seoTitle: content.seoTitle,
      seoDescription: content.seoDescription,
      status: "PUBLISHED",
      publishedAt: row.publishedAt ?? now,
      draft: Prisma.DbNull,
      draftUpdatedAt: null,
    },
    select: { id: true, slug: true, title: true },
  });
  return { ...updated, wasDraft: row.status === "DRAFT" };
}

/** Hides a page from the store (it keeps its content and can be republished). */
export async function unpublishContentPage(id: string, db: DbClient = prisma) {
  const row = await db.contentPage.findUnique({ where: { id }, select: { status: true } });
  if (!row) throw new DomainError("NOT_FOUND", "Page not found");
  return db.contentPage.update({
    where: { id },
    data: { status: "DRAFT" },
    select: { id: true, slug: true, title: true },
  });
}

export async function discardPageDraft(id: string, db: DbClient = prisma) {
  const row = await db.contentPage.findUnique({ where: { id }, select: { slug: true } });
  if (!row) throw new DomainError("NOT_FOUND", "Page not found");
  await db.contentPage.update({
    where: { id },
    data: { draft: Prisma.DbNull, draftUpdatedAt: null },
  });
  return { slug: row.slug };
}

/** Deletes a custom page. Standard pages are linked from menus and checkout; unpublish them instead. */
export async function deleteContentPage(id: string, db: DbClient = prisma) {
  const row = await db.contentPage.findUnique({
    where: { id },
    select: { slug: true, title: true },
  });
  if (!row) throw new DomainError("NOT_FOUND", "Page not found");
  if (STANDARD_SLUGS.has(row.slug)) {
    throw new DomainError("CONFLICT", "Standard pages can't be deleted. Unpublish it instead.");
  }
  await db.contentPage.delete({ where: { id } });
  return row;
}

export async function listSizeGuideOptions(db: DbClient = prisma) {
  return db.sizeGuide.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
}
