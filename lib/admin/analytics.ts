import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import { REVERSAL_REASON } from "@/lib/format/payment-state";
import { Prisma } from "@/lib/generated/prisma/client";
import { toCsv } from "@/lib/inventory/csv";
import { toProviderDecimal } from "@/lib/payments/amounts";
import { getSettings } from "@/lib/services/settings";
import type { AnalyticsRange, AnalyticsReport } from "@/lib/validations/analytics";

/**
 * Store analytics from verified records only.
 *
 * - An order counts once its payment was verified by Stripe/PayPal (`paidAt`
 *   set, payment status PAID / PARTIALLY_REFUNDED / REFUNDED). Unpaid,
 *   pending, and failed checkouts never count as revenue.
 * - Orders are attributed to the day they were paid (UTC), in the store
 *   currency. Gross = order totals; refunds of those orders are subtracted
 *   for net revenue. "Refunds issued" separately reports refunds completed
 *   in the window, whenever the order was paid.
 * - Nothing here returns personal data: customers are counted, never listed.
 */

const PAID = Prisma.sql`'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'`;

function paidOrders(range: AnalyticsRange, currency: string) {
  return Prisma.sql`
    SELECT "id", "paidAt", "total", "amountRefunded", "discountTotal", "discountCode", "email"
    FROM "Order"
    WHERE "paidAt" >= ${range.start} AND "paidAt" < ${range.end}
      AND "currency" = ${currency}
      AND "paymentStatus"::text IN (${PAID})`;
}

const n = (value: bigint | number | null | undefined) => Number(value ?? 0);

export type AnalyticsData = Awaited<ReturnType<typeof loadAnalytics>>;

export async function loadAnalytics(range: AnalyticsRange, db: DbClient = prisma) {
  const { shipping } = await getSettings(["shipping"] as const, db);
  const currency = shipping.currency;
  const paid = paidOrders(range, currency);

  const [
    totals,
    units,
    series,
    products,
    collections,
    discounts,
    markdown,
    payments,
    refunds,
    customers,
    lowStock,
  ] = await Promise.all([
    db.$queryRaw<
      Array<{
        orders: bigint;
        gross: bigint | null;
        refunded: bigint | null;
        discount: bigint | null;
      }>
    >`
      WITH paid AS (${paid})
      SELECT COUNT(*) AS "orders", SUM("total") AS "gross", SUM("amountRefunded") AS "refunded",
             SUM("discountTotal") AS "discount"
      FROM paid`,
    db.$queryRaw<Array<{ units: bigint | null }>>`
      WITH paid AS (${paid})
      SELECT SUM(oi."quantity") AS "units"
      FROM "OrderItem" oi JOIN paid o ON o."id" = oi."orderId"`,
    db.$queryRaw<
      Array<{ bucket: Date; orders: bigint; gross: bigint | null; refunded: bigint | null }>
    >`
      WITH paid AS (${paid})
      SELECT date_trunc(${range.bucket}, "paidAt") AS "bucket", COUNT(*) AS "orders",
             SUM("total") AS "gross", SUM("amountRefunded") AS "refunded"
      FROM paid GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<
      Array<{
        categorySlug: string;
        categoryName: string;
        productId: string;
        productName: string;
        productSlug: string;
        units: bigint;
        sales: bigint;
      }>
    >`
      WITH paid AS (${paid})
      SELECT c."slug" AS "categorySlug", c."name" AS "categoryName",
             p."id" AS "productId", p."name" AS "productName", p."slug" AS "productSlug",
             SUM(oi."quantity") AS "units", SUM(oi."lineTotal") AS "sales"
      FROM "OrderItem" oi
      JOIN paid o ON o."id" = oi."orderId"
      JOIN "Product" p ON p."id" = oi."productId"
      JOIN "ProductCategory" c ON c."id" = p."categoryId"
      GROUP BY 1, 2, 3, 4, 5
      ORDER BY "units" DESC, "sales" DESC, p."name" ASC`,
    db.$queryRaw<
      Array<{
        id: string;
        name: string;
        slug: string;
        orders: bigint;
        units: bigint;
        sales: bigint;
      }>
    >`
      WITH paid AS (${paid})
      SELECT col."id", col."name", col."slug", COUNT(DISTINCT oi."orderId") AS "orders",
             SUM(oi."quantity") AS "units", SUM(oi."lineTotal") AS "sales"
      FROM "OrderItem" oi
      JOIN paid o ON o."id" = oi."orderId"
      JOIN "ProductCollection" pc ON pc."productId" = oi."productId"
      JOIN "Collection" col ON col."id" = pc."collectionId"
      GROUP BY 1, 2, 3
      ORDER BY "sales" DESC, col."name" ASC`,
    db.$queryRaw<Array<{ code: string; orders: bigint; discount: bigint; gross: bigint }>>`
      WITH paid AS (${paid})
      SELECT "discountCode" AS "code", COUNT(*) AS "orders", SUM("discountTotal") AS "discount",
             SUM("total") AS "gross"
      FROM paid
      WHERE "discountCode" IS NOT NULL AND "discountTotal" > 0
      GROUP BY 1 ORDER BY "orders" DESC, "discount" DESC`,
    db.$queryRaw<Array<{ markdown: bigint | null; units: bigint | null }>>`
      WITH paid AS (${paid})
      SELECT SUM(GREATEST(oi."compareAtPrice" - oi."unitPrice", 0) * oi."quantity") AS "markdown",
             SUM(oi."quantity") FILTER (WHERE oi."compareAtPrice" > oi."unitPrice") AS "units"
      FROM "OrderItem" oi JOIN paid o ON o."id" = oi."orderId"`,
    db.$queryRaw<
      Array<{ provider: string; method: string | null; payments: bigint; amount: bigint }>
    >`
      WITH paid AS (${paid})
      SELECT pay."provider"::text AS "provider", pay."methodType" AS "method",
             COUNT(*) AS "payments", SUM(pay."amount") AS "amount"
      FROM "Payment" pay JOIN paid o ON o."id" = pay."orderId"
      WHERE pay."status" = 'SUCCEEDED'
      GROUP BY 1, 2 ORDER BY "amount" DESC`,
    db.$queryRaw<Array<{ provider: string; reversal: boolean; refunds: bigint; amount: bigint }>>`
      SELECT pay."provider"::text AS "provider",
             COALESCE(r."reason" = ${REVERSAL_REASON}, false) AS "reversal",
             COUNT(*) AS "refunds", SUM(r."amount") AS "amount"
      FROM "Refund" r JOIN "Payment" pay ON pay."id" = r."paymentId"
      WHERE r."status" = 'SUCCEEDED'
        AND r."processedAt" >= ${range.start} AND r."processedAt" < ${range.end}
        AND r."currency" = ${currency}
      GROUP BY 1, 2 ORDER BY "amount" DESC`,
    db.$queryRaw<Array<{ buyers: bigint; returning: bigint; repeat: bigint }>>`
      WITH paid AS (${paid}),
      buyers AS (
        SELECT "email", MIN("paidAt") AS "first", COUNT(*) AS "orders" FROM paid GROUP BY 1
      )
      SELECT COUNT(*) AS "buyers",
             COUNT(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM "Order" earlier
               WHERE earlier."email" = b."email" AND earlier."paidAt" < b."first"
                 AND earlier."paymentStatus"::text IN (${PAID})
             )) AS "returning",
             COUNT(*) FILTER (WHERE b."orders" > 1) AS "repeat"
      FROM buyers b`,
    db.$queryRaw<
      Array<{
        sku: string;
        productName: string;
        productSlug: string;
        size: string;
        color: string;
        available: number;
        threshold: number;
      }>
    >`
      SELECT v."sku", p."name" AS "productName", p."slug" AS "productSlug", v."size", v."color",
             (v."stock" - v."reservedStock")::int AS "available",
             v."lowStockThreshold" AS "threshold"
      FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
      WHERE v."isActive" AND p."isActive" AND p."status" = 'PUBLISHED'
        AND (v."stock" - v."reservedStock") <= v."lowStockThreshold"
      ORDER BY (v."stock" - v."reservedStock") ASC, p."name" ASC
      LIMIT 50`,
  ]);

  const total = totals[0];
  const orders = n(total?.orders);
  const gross = n(total?.gross);
  const refunded = n(total?.refunded);

  // Fill empty buckets with real zeros.
  const byBucket = new Map(
    series.map((row) => [
      row.bucket.toISOString().slice(0, range.bucket === "month" ? 7 : 10),
      row,
    ]),
  );
  const points: Array<{
    bucket: string;
    orders: number;
    gross: number;
    refunded: number;
    net: number;
  }> = [];
  const cursor = new Date(range.start);
  if (range.bucket === "month") cursor.setUTCDate(1);
  while (cursor < range.end) {
    const key = cursor.toISOString().slice(0, range.bucket === "month" ? 7 : 10);
    const row = byBucket.get(key);
    const pointGross = n(row?.gross);
    const pointRefunded = n(row?.refunded);
    points.push({
      bucket: range.bucket === "month" ? `${key}-01` : key,
      orders: n(row?.orders),
      gross: pointGross,
      refunded: pointRefunded,
      net: pointGross - pointRefunded,
    });
    if (range.bucket === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  // Best sellers per category, T-shirts and hoodies first.
  const categories = new Map<
    string,
    {
      slug: string;
      name: string;
      products: Array<{ id: string; name: string; slug: string; units: number; sales: number }>;
    }
  >();
  for (const row of products) {
    const entry = categories.get(row.categorySlug) ?? {
      slug: row.categorySlug,
      name: row.categoryName,
      products: [],
    };
    entry.products.push({
      id: row.productId,
      name: row.productName,
      slug: row.productSlug,
      units: n(row.units),
      sales: n(row.sales),
    });
    categories.set(row.categorySlug, entry);
  }
  const order = (slug: string) => (slug === "t-shirts" ? 0 : slug === "hoodies" ? 1 : 2);
  const bestSellers = [...categories.values()]
    .sort((a, b) => order(a.slug) - order(b.slug) || a.name.localeCompare(b.name))
    .map((category) => ({ ...category, products: category.products.slice(0, 10) }));

  const refundRows = refunds.map((row) => ({
    provider: row.provider,
    reversal: row.reversal,
    refunds: n(row.refunds),
    amount: n(row.amount),
  }));
  const customer = customers[0];
  const buyers = n(customer?.buyers);
  const returning = n(customer?.returning);

  return {
    currency,
    range: { from: range.from, to: range.to, bucket: range.bucket },
    summary: {
      orders,
      gross,
      refunded,
      net: gross - refunded,
      averageOrderValue: orders ? Math.round(gross / orders) : 0,
      units: n(units[0]?.units),
      codeDiscounts: n(total?.discount),
      saleMarkdown: n(markdown[0]?.markdown),
      refundsIssued: refundRows.reduce((sum, row) => sum + row.amount, 0),
      customers: { buyers, returning, new: buyers - returning, repeatInRange: n(customer?.repeat) },
    },
    series: points,
    bestSellers,
    collections: collections.map((row) => ({
      name: row.name,
      slug: row.slug,
      orders: n(row.orders),
      units: n(row.units),
      sales: n(row.sales),
    })),
    discounts: discounts.map((row) => ({
      code: row.code,
      orders: n(row.orders),
      discount: n(row.discount),
      gross: n(row.gross),
    })),
    markdownUnits: n(markdown[0]?.units),
    payments: payments.map((row) => ({
      provider: row.provider,
      method: row.method,
      payments: n(row.payments),
      amount: n(row.amount),
    })),
    refunds: refundRows,
    lowStock,
  };
}

/** One report as CSV rows (amounts in major units, no personal data). */
export function analyticsCsv(data: AnalyticsData, report: AnalyticsReport) {
  const money = (amount: number) => toProviderDecimal(amount, data.currency);
  const meta = [["from", data.range.from, "to", data.range.to, "currency", data.currency]];
  const rows: Array<Array<string | number | null>> = (() => {
    switch (report) {
      case "summary":
        return [
          ["metric", "value"],
          ["paid_orders", data.summary.orders],
          ["gross_revenue", money(data.summary.gross)],
          ["refunded_of_these_orders", money(data.summary.refunded)],
          ["net_revenue", money(data.summary.net)],
          ["average_order_value", money(data.summary.averageOrderValue)],
          ["units_sold", data.summary.units],
          ["code_discounts", money(data.summary.codeDiscounts)],
          ["sale_markdown", money(data.summary.saleMarkdown)],
          ["refunds_issued_in_period", money(data.summary.refundsIssued)],
          ["customers", data.summary.customers.buyers],
          ["returning_customers", data.summary.customers.returning],
          ["new_customers", data.summary.customers.new],
        ];
      case "revenue":
        return [
          ["period", "paid_orders", "gross", "refunded", "net"],
          ...data.series.map((point) => [
            point.bucket,
            point.orders,
            money(point.gross),
            money(point.refunded),
            money(point.net),
          ]),
        ];
      case "products":
        return [
          ["category", "product", "slug", "units", "sales_before_refunds"],
          ...data.bestSellers.flatMap((category) =>
            category.products.map((product) => [
              category.name,
              product.name,
              product.slug,
              product.units,
              money(product.sales),
            ]),
          ),
        ];
      case "collections":
        return [
          ["collection", "slug", "orders", "units", "sales_before_refunds"],
          ...data.collections.map((row) => [
            row.name,
            row.slug,
            row.orders,
            row.units,
            money(row.sales),
          ]),
        ];
      case "discounts":
        return [
          ["code", "orders", "discount_given", "order_totals"],
          ...data.discounts.map((row) => [
            row.code,
            row.orders,
            money(row.discount),
            money(row.gross),
          ]),
        ];
      case "payments":
        return [
          ["provider", "method", "payments", "amount"],
          ...data.payments.map((row) => [
            row.provider,
            row.method,
            row.payments,
            money(row.amount),
          ]),
        ];
      case "refunds":
        return [
          ["provider", "type", "refunds", "amount"],
          ...data.refunds.map((row) => [
            row.provider,
            row.reversal ? "reversal" : "refund",
            row.refunds,
            money(row.amount),
          ]),
        ];
      case "low-stock":
        return [
          ["sku", "product", "color", "size", "available", "low_stock_threshold"],
          ...data.lowStock.map((row) => [
            row.sku,
            row.productName,
            row.color,
            row.size,
            row.available,
            row.threshold,
          ]),
        ];
    }
  })();
  return toCsv([...meta, [], ...rows]);
}
