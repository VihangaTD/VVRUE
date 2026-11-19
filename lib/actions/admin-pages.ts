"use server";

import { updateTag } from "next/cache";
import { z } from "zod";

import { adminAction } from "@/lib/auth/admin-action";
import { CACHE_TAGS } from "@/lib/cache-tags";
import {
  createContentPage,
  deleteContentPage,
  discardPageDraft,
  publishContentPage,
  savePageDraft,
  unpublishContentPage,
} from "@/lib/services/admin-pages";
import { newPageSchema, pageContentSchema } from "@/lib/validations/cms";
import { idSchema } from "@/lib/validations/common";

const draftStamp = z.iso.datetime({ offset: true }).nullable();

export const createPageAction = adminAction(newPageSchema, async (input, { audit }) => {
  const page = await createContentPage(input);
  await audit({
    action: "page.create",
    entityType: "page",
    entityId: page.id,
    summary: `Created page ${page.title} (/pages/${page.slug})`,
  });
  return page;
});

export const savePageDraftAction = adminAction(
  z.object({ id: idSchema, value: pageContentSchema, base: draftStamp }),
  async ({ id, value, base }) => savePageDraft(id, value, { baseDraftUpdatedAt: base }),
);

export const publishPageAction = adminAction(
  z.object({ id: idSchema, draftUpdatedAt: draftStamp }),
  async ({ id, draftUpdatedAt }, { audit }) => {
    const page = await publishContentPage(id, { draftUpdatedAt });
    await audit({
      action: "page.publish",
      entityType: "page",
      entityId: page.id,
      summary: `Published page ${page.title}`,
      changes: { slug: page.slug, firstPublish: page.wasDraft },
    });
    updateTag(CACHE_TAGS.content);
    return page;
  },
);

export const unpublishPageAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const page = await unpublishContentPage(id);
    await audit({
      action: "page.unpublish",
      entityType: "page",
      entityId: page.id,
      summary: `Unpublished page ${page.title}`,
    });
    updateTag(CACHE_TAGS.content);
    return page;
  },
);

export const discardPageDraftAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const page = await discardPageDraft(id);
    await audit({
      action: "page.discard",
      entityType: "page",
      entityId: id,
      summary: `Discarded unpublished changes to /pages/${page.slug}`,
    });
    return page;
  },
);

export const deletePageAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const page = await deleteContentPage(id);
    await audit({
      action: "page.delete",
      entityType: "page",
      entityId: id,
      summary: `Deleted page ${page.title} (/pages/${page.slug})`,
    });
    updateTag(CACHE_TAGS.content);
    return page;
  },
  { roles: ["OWNER", "ADMIN"] },
);
