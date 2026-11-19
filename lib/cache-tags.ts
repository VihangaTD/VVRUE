/**
 * Cache tags for `"use cache"` data. Admin mutations call
 * `revalidateTag(...)` / `updateTag(...)` with these after writing.
 */
export const CACHE_TAGS = {
  navigation: "navigation",
  banners: "banners",
  collections: "collections",
  categories: "categories",
  products: "products",
  settings: "settings",
  content: "content",
  homepage: "homepage",
  reviews: "reviews",
} as const;

export type CacheTag = (typeof CACHE_TAGS)[keyof typeof CACHE_TAGS];

export const productTag = (slug: string) => `product:${slug}`;
