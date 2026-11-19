"use server";

import { z } from "zod";

import { parseCatalogQuery, type CatalogScope } from "@/lib/catalog/query";
import { isProductSort } from "@/lib/catalog/sorts";
import {
  getProductCardsByIds,
  getWishlistItems,
  type ProductCard,
  type WishlistItem,
} from "@/lib/services/catalog";
import { countCatalog } from "@/lib/storefront/catalog-search";
import { idSchema, searchQuerySchema } from "@/lib/validations/common";

const slug = z.string().regex(/^[a-z0-9-]{1,120}$/);

const scopeSchema: z.ZodType<CatalogScope> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("category"), slug }),
  z.object({ kind: z.literal("collection"), slug }),
  z.object({ kind: z.literal("new") }),
  z.object({ kind: z.literal("best") }),
  z.object({ kind: z.literal("sale") }),
  z.object({ kind: z.literal("search"), q: searchQuerySchema.pipe(z.string().min(1)) }),
]);

const countInput = z.object({
  scope: scopeSchema,
  /** Serialised catalog query string (validated again by parseCatalogQuery). */
  search: z.string().max(2000),
  defaultSort: z.string().refine(isProductSort),
});

/** Live result count for the filter sheet's "Show N products" button. */
export async function countCatalogResultsAction(input: unknown): Promise<number | null> {
  const parsed = countInput.safeParse(input);
  if (!parsed.success) return null;
  const { scope, search, defaultSort } = parsed.data;
  const query = parseCatalogQuery(new URLSearchParams(search), {
    defaultSort: isProductSort(defaultSort) ? defaultSort : "featured",
  });
  return countCatalog(scope, query);
}

/** Product cards for ids stored on this device (recently viewed). Unknown or unpublished ids are dropped. */
export async function getWishlistProductsAction(ids: unknown): Promise<ProductCard[]> {
  const parsed = z.array(idSchema).max(100).safeParse(ids);
  if (!parsed.success) return [];
  return getProductCardsByIds([...new Set(parsed.data)]);
}

/**
 * Current product data for wishlist ids stored on this device, plus the ids
 * that no longer exist (deleted or unpublished), so the device can prune them.
 */
export async function getWishlistItemsAction(
  ids: unknown,
): Promise<{ items: WishlistItem[]; missing: string[] }> {
  const parsed = z.array(idSchema).max(100).safeParse(ids);
  if (!parsed.success) return { items: [], missing: [] };
  return getWishlistItems([...new Set(parsed.data)]);
}
