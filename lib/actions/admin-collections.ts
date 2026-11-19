"use server";

import { updateTag } from "next/cache";
import { z } from "zod";

import { refreshCatalog } from "@/lib/admin/storefront-cache";
import { adminAction } from "@/lib/auth/admin-action";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { deleteCollection, moveCollection, saveCollection } from "@/lib/services/admin-collections";
import { idSchema } from "@/lib/validations/common";
import { collectionInputSchema } from "@/lib/validations/product";

function refreshCollections() {
  refreshCatalog();
  updateTag(CACHE_TAGS.navigation);
}

export const saveCollectionAction = adminAction(
  z.object({ id: idSchema.nullable(), data: collectionInputSchema }),
  async ({ id, data }, { audit }) => {
    const saved = await saveCollection(id, data);
    await audit({
      action: id ? "collection.update" : "collection.create",
      entityType: "collection",
      entityId: saved.id,
      summary: `${id ? "Updated" : "Created"} collection ${data.name}`,
      changes: {
        slug: saved.slug,
        isActive: data.isActive,
        isFeatured: data.isFeatured,
        previousSlug: saved.previousSlug,
      },
    });
    refreshCollections();
    return saved;
  },
);

export const moveCollectionAction = adminAction(
  z.object({ id: idSchema, direction: z.enum(["up", "down"]) }),
  async ({ id, direction }, { audit }) => {
    const moved = await moveCollection(id, direction);
    if (moved) {
      await audit({
        action: "collection.reorder",
        entityType: "collection",
        entityId: id,
        summary: `Moved collection ${direction}`,
      });
      refreshCollections();
    }
    return { moved };
  },
);

export const deleteCollectionAction = adminAction(
  z.object({ id: idSchema }),
  async ({ id }, { audit }) => {
    const deleted = await deleteCollection(id);
    await audit({
      action: "collection.delete",
      entityType: "collection",
      entityId: id,
      summary: `Deleted collection ${deleted.name}`,
    });
    refreshCollections();
    return { id };
  },
);
