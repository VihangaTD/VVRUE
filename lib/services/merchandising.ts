import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import {
  getProductCardsByIds,
  listPublishedProducts,
  type ProductCard,
} from "@/lib/services/catalog";

export type BestSellerFallback = "flagged" | "featured" | "newest" | "none";

export type BestSellers = {
  items: ProductCard[];
  /** `sales` = ranked purely by units sold; `mixed` = sales topped up by the fallback. */
  source: "sales" | "mixed" | "fallback" | "empty";
};

/** Product ids ranked by units sold in paid orders within the window (refunds excluded). */
export async function rankProductsBySales(
  { windowDays, limit, now = new Date() }: { windowDays: number; limit: number; now?: Date },
  db: DbClient = prisma,
): Promise<Array<{ productId: string; unitsSold: number }>> {
  const since = new Date(now.getTime() - windowDays * 86_400_000);
  const rows = await db.$queryRaw<Array<{ productId: string; unitsSold: bigint }>>`
    SELECT oi."productId", SUM(oi."quantity")::bigint AS "unitsSold"
    FROM "OrderItem" oi
    JOIN "Order" o ON o."id" = oi."orderId"
    WHERE o."paymentStatus" IN ('PAID', 'PARTIALLY_REFUNDED')
      AND o."paidAt" >= ${since}
      AND oi."productId" IS NOT NULL
    GROUP BY oi."productId"
    ORDER BY "unitsSold" DESC, MAX(o."paidAt") DESC
    LIMIT ${limit}`;
  return rows.map((row) => ({ productId: row.productId, unitsSold: Number(row.unitsSold) }));
}

/**
 * Best sellers from real sales data. If fewer than `limit` published
 * products have sold in the window, the list is topped up from the
 * configured fallback (merchant-flagged best sellers, featured, or newest).
 */
export async function getBestSellerProducts(
  {
    limit,
    windowDays = 90,
    fallback = "flagged",
    now = new Date(),
  }: { limit: number; windowDays?: number; fallback?: BestSellerFallback; now?: Date },
  db: DbClient = prisma,
): Promise<BestSellers> {
  // Over-fetch: some top sellers may since have been archived.
  const ranked = await rankProductsBySales({ windowDays, limit: limit * 3, now }, db);
  const sold = (
    await getProductCardsByIds(
      ranked.map((row) => row.productId),
      { now, db },
    )
  ).slice(0, limit);

  if (sold.length >= limit || fallback === "none") {
    return { items: sold, source: sold.length > 0 ? "sales" : "empty" };
  }

  const filler = await listPublishedProducts(
    {
      ...(fallback === "flagged" ? { bestSeller: true } : {}),
      ...(fallback === "featured" ? { featured: true } : {}),
      sort: fallback === "newest" ? "newest" : "featured",
      excludeIds: sold.map((product) => product.id),
      pageSize: limit - sold.length,
    },
    { now, db },
  );
  const items = [...sold, ...filler.items];
  return {
    items,
    source: items.length === 0 ? "empty" : sold.length === 0 ? "fallback" : "mixed",
  };
}
