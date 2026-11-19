"use server";

import { updateTag } from "next/cache";
import { z } from "zod";

import { adminAction } from "@/lib/auth/admin-action";
import { CACHE_TAGS } from "@/lib/cache-tags";
import {
  discardDocumentDraft,
  listRevisions,
  publishDocument,
  restoreRevision,
  saveDocumentDraft,
} from "@/lib/services/cms";
import {
  announcementsDocumentSchema,
  CONTENT_DOCUMENT_KEYS,
  CONTENT_DOCUMENTS,
  footerDocumentSchema,
  homepageDocumentSchema,
  navigationDocumentSchema,
  type ContentDocumentKey,
} from "@/lib/validations/cms";

/** Storefront cache each document feeds. */
const DOCUMENT_TAGS: Record<ContentDocumentKey, string[]> = {
  homepage: [CACHE_TAGS.homepage],
  navigation: [CACHE_TAGS.navigation],
  announcements: [CACHE_TAGS.banners],
  footer: [CACHE_TAGS.content],
};

const keySchema = z.enum(CONTENT_DOCUMENT_KEYS as [ContentDocumentKey, ...ContentDocumentKey[]]);
const baseSchema = z.iso.datetime({ offset: true }).nullable();

/** Validated per document, so field errors point at the exact block. */
const draftInputSchema = z.discriminatedUnion("key", [
  z.object({ key: z.literal("homepage"), value: homepageDocumentSchema, base: baseSchema }),
  z.object({ key: z.literal("navigation"), value: navigationDocumentSchema, base: baseSchema }),
  z.object({
    key: z.literal("announcements"),
    value: announcementsDocumentSchema,
    base: baseSchema,
  }),
  z.object({ key: z.literal("footer"), value: footerDocumentSchema, base: baseSchema }),
]);

export const saveContentDraftAction = adminAction(
  draftInputSchema,
  async ({ key, value, base }, { context }) =>
    saveDocumentDraft(key, value, { adminUserId: context.user.id, baseDraftUpdatedAt: base }),
);

export const discardContentDraftAction = adminAction(
  z.object({ key: keySchema }),
  async ({ key }, { audit }) => {
    const result = await discardDocumentDraft(key);
    if (result.discarded) {
      await audit({
        action: "content.discard",
        entityType: "content",
        entityId: key,
        summary: `Discarded unpublished ${CONTENT_DOCUMENTS[key].label.toLowerCase()} changes`,
      });
    }
    return result;
  },
);

export const publishContentAction = adminAction(
  z.object({ key: keySchema, draftUpdatedAt: z.iso.datetime({ offset: true }) }),
  async ({ key, draftUpdatedAt }, { context, audit }) => {
    const result = await publishDocument(key, { adminUserId: context.user.id, draftUpdatedAt });
    await audit({
      action: "content.publish",
      entityType: "content",
      entityId: key,
      summary: `Published ${CONTENT_DOCUMENTS[key].label.toLowerCase()} (version ${result.version})`,
      changes: { version: result.version },
    });
    for (const tag of DOCUMENT_TAGS[key]) updateTag(tag);
    return result;
  },
);

export const listRevisionsAction = adminAction(z.object({ key: keySchema }), async ({ key }) =>
  listRevisions(key),
);

export const restoreRevisionAction = adminAction(
  z.object({ key: keySchema, version: z.number().int().min(1) }),
  async ({ key, version }, { context, audit }) => {
    const result = await restoreRevision(key, version, { adminUserId: context.user.id });
    await audit({
      action: "content.restore",
      entityType: "content",
      entityId: key,
      summary: `Loaded ${CONTENT_DOCUMENTS[key].label.toLowerCase()} version ${version} into the draft`,
      changes: { version },
    });
    return result;
  },
);
