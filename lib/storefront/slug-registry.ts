import { logger } from "@/lib/observability/logger";
import { prisma } from "@/lib/db/client";

/**
 * In-memory index of routable storefront slugs, used by Proxy to return a
 * real HTTP 404 for unknown products/categories/collections/pages *before*
 * the partially prerendered shell starts streaming (after which the status
 * is fixed at 200). Refreshed at most every TTL_MS per server instance.
 */

const TTL_MS = 30_000;
/** A miss reloads the registry if it's at least this old, so newly published items appear at once. */
const MISS_RECHECK_MS = 2_000;

/** `collections` covers /collections/[slug], which serves collections and categories. */
export type SlugKind = "products" | "collections" | "pages";

type Registry = Record<SlugKind, Set<string>>;

let cache: { registry: Registry; loadedAt: number } | null = null;
let inflight: Promise<Registry> | null = null;

async function load(): Promise<Registry> {
  const [products, categories, collections, pages] = await Promise.all([
    prisma.product.findMany({
      where: { status: "PUBLISHED", isActive: true },
      select: { slug: true },
    }),
    prisma.productCategory.findMany({ where: { isActive: true }, select: { slug: true } }),
    prisma.collection.findMany({ where: { isActive: true }, select: { slug: true } }),
    prisma.contentPage.findMany({ where: { status: "PUBLISHED" }, select: { slug: true } }),
  ]);
  const toSet = (rows: Array<{ slug: string }>) => new Set(rows.map((row) => row.slug));
  return {
    products: toSet(products),
    collections: toSet([...collections, ...categories]),
    pages: toSet(pages),
  };
}

/** Returns true/false when known, or null if the registry couldn't be loaded (fail open). */
export async function slugExists(
  kind: SlugKind,
  slug: string,
  now = Date.now(),
): Promise<boolean | null> {
  try {
    const reload = async () => {
      inflight ??= load().finally(() => {
        inflight = null;
      });
      cache = { registry: await inflight, loadedAt: now };
      return cache.registry;
    };
    if (!cache || now - cache.loadedAt > TTL_MS) await reload();
    if (cache?.registry[kind].has(slug)) return true;
    // Possibly published since the last load: check again (rate-limited).
    if (cache && now - cache.loadedAt > MISS_RECHECK_MS) return (await reload())[kind].has(slug);
    return false;
  } catch (error) {
    logger.error("[proxy] slug registry unavailable; letting the request through", error);
    return null;
  }
}

/** Test helper. */
export function resetSlugRegistry() {
  cache = null;
  inflight = null;
}
