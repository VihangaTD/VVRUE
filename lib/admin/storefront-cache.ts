import "server-only";

import { updateTag } from "next/cache";

import { CACHE_TAGS, productTag } from "@/lib/cache-tags";

/**
 * Expires every cached storefront read a catalog change can affect (listings,
 * search, collections, homepage rails, and the product pages themselves) so
 * the next visit shows fresh data. Server Actions only.
 */
export function refreshCatalog(slugs: ReadonlyArray<string | null | undefined> = []) {
  updateTag(CACHE_TAGS.products);
  updateTag(CACHE_TAGS.collections);
  updateTag(CACHE_TAGS.homepage);
  for (const slug of new Set(slugs)) if (slug) updateTag(productTag(slug));
}
