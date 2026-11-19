import "server-only";

import { fillSeries, percentChange, periodRange, type PeriodKey } from "@/lib/admin/periods";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import { getSettings } from "@/lib/services/settings";

/** Orders that took money (refunds are reported separately, not hidden). */
const PAID_STATUSES = ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"] as const;

function paidWhere(start: Date, end: Date, currency: string): Prisma.OrderWhereInput {
  return { paidAt: { gte: start, lt: end }, paymentStatus: { in: [...PAID_STATUSES] }, currency };
}

async function salesTotals(start: Date, end: Date, currency: string, db: DbClient) {
  const where = paidWhere(start, end, currency);
  const [orders, units] = await Promise.all([
    db.order.aggregate({
      where,
      _sum: { total: true, amountRefunded: true },
      _count: { _all: true },
    }),
    db.orderItem.aggregate({ where: { order: where }, _sum: { quantity: true } }),
  ]);
  const gross = orders._sum.total ?? 0;
  const refunded = orders._sum.amountRefunded ?? 0;
  const count = orders._count._all;
  return {
    gross,
    refunded,
    net: gross - refunded,
    orders: count,
    averageOrderValue: count > 0 ? Math.round(gross / count) : 0,
    units: units._sum.quantity ?? 0,
  };
}

/**
 * Every dashboard figure, straight from the database. Authorizes itself.
 * Revenue counts orders by payment date in the store currency; buckets are UTC.
 */
export async function getDashboardData(
  period: PeriodKey,
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
) {
  await requireAdmin();
  return loadDashboardData(period, { now, db });
}

/** Unguarded loader (tests and the guarded wrapper above). */
export async function loadDashboardData(
  period: PeriodKey,
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
) {
  const { shipping, store } = await getSettings(["shipping", "store"] as const, db);
  const currency = shipping.currency;
  const range = periodRange(period, now);

  const [
    current,
    previous,
    seriesRows,
    lowStock,
    lowStockCount,
    pendingFulfillment,
    recentOrders,
    totalOrdersEver,
  ] = await Promise.all([
    salesTotals(range.start, range.end, currency, db),
    salesTotals(range.previousStart, range.previousEnd, currency, db),
    db.$queryRaw<Array<{ bucket: Date; revenue: bigint | number; orders: bigint | number }>>`
        SELECT date_trunc(${range.bucket}, "paidAt") AS "bucket",
               COALESCE(SUM("total"), 0) AS "revenue",
               COUNT(*) AS "orders"
        FROM "Order"
        WHERE "paidAt" >= ${range.start} AND "paidAt" < ${range.end}
          AND "currency" = ${currency}
          AND "paymentStatus"::text IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
        GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<
      Array<{
        id: string;
        sku: string;
        size: string;
        color: string;
        available: number;
        threshold: number;
        productId: string;
        productName: string;
      }>
    >`
        SELECT v."id", v."sku", v."size", v."color",
               (v."stock" - v."reservedStock")::int AS "available",
               v."lowStockThreshold" AS "threshold",
               p."id" AS "productId", p."name" AS "productName"
        FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
        WHERE v."isActive" AND p."isActive" AND p."status" = 'PUBLISHED'
          AND (v."stock" - v."reservedStock") <= v."lowStockThreshold"
        ORDER BY (v."stock" - v."reservedStock") ASC, p."name" ASC
        LIMIT 6`,
    db.$queryRaw<Array<{ count: bigint | number }>>`
        SELECT COUNT(*) AS "count"
        FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
        WHERE v."isActive" AND p."isActive" AND p."status" = 'PUBLISHED'
          AND (v."stock" - v."reservedStock") <= v."lowStockThreshold"`,
    db.order.count({
      where: {
        status: "CONFIRMED",
        paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED"] },
        fulfillmentStatus: { in: ["UNFULFILLED", "PROCESSING", "PACKED"] },
      },
    }),
    db.order.findMany({
      orderBy: { placedAt: "desc" },
      take: 8,
      select: {
        id: true,
        orderNumber: true,
        email: true,
        total: true,
        currency: true,
        status: true,
        paymentStatus: true,
        fulfillmentStatus: true,
        placedAt: true,
        _count: { select: { items: true } },
      },
    }),
    db.order.count(),
  ]);

  const series = fillSeries(
    seriesRows.map((row) => ({
      bucket: row.bucket,
      revenue: Number(row.revenue),
      orders: Number(row.orders),
    })),
    range,
  );

  return {
    period,
    currency,
    demoMode: store.demoMode,
    range: { start: range.start.toISOString(), end: range.end.toISOString(), bucket: range.bucket },
    kpis: {
      revenue: {
        value: current.net,
        gross: current.gross,
        refunded: current.refunded,
        change: percentChange(current.net, previous.net),
      },
      orders: { value: current.orders, change: percentChange(current.orders, previous.orders) },
      averageOrderValue: {
        value: current.averageOrderValue,
        change: percentChange(current.averageOrderValue, previous.averageOrderValue),
      },
      units: { value: current.units, change: percentChange(current.units, previous.units) },
      lowStock: { value: Number(lowStockCount[0]?.count ?? 0) },
      pendingFulfillment: { value: pendingFulfillment },
    },
    series,
    lowStock,
    recentOrders: recentOrders.map(({ _count, placedAt, ...order }) => ({
      ...order,
      itemCount: _count.items,
      placedAt: placedAt.toISOString(),
    })),
    hasAnyOrders: totalOrdersEver > 0,
  };
}

export type DashboardData = Awaited<ReturnType<typeof loadDashboardData>>;
