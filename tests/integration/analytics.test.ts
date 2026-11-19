import { describe, expect, it } from "vitest";

import { analyticsCsv, loadAnalytics } from "@/lib/admin/analytics";
import { prisma } from "@/lib/db/prisma";
import { REVERSAL_REASON } from "@/lib/format/payment-state";
import {
  markOrderPaid,
  markRefundSucceeded,
  recordPaymentAttempt,
  recordRefund,
} from "@/lib/services/orders";
import { parseAnalyticsRange } from "@/lib/validations/analytics";

import { createProduct, placeOrder } from "./factories";

const system = { actorType: "SYSTEM" as const };

async function categorize(productId: string, slug: "t-shirts" | "hoodies") {
  const category = await prisma.productCategory.upsert({
    where: { slug },
    create: { slug, name: slug === "t-shirts" ? "T-Shirts" : "Hoodies" },
    update: {},
  });
  await prisma.product.update({ where: { id: productId }, data: { categoryId: category.id } });
}

async function pay(
  orderId: string,
  total: number,
  provider: "STRIPE" | "PAYPAL",
  paidAt = new Date(),
) {
  const reference = `${provider}_${orderId}`;
  await recordPaymentAttempt({ orderId, provider, providerReference: reference });
  await markOrderPaid({
    provider,
    providerReference: reference,
    providerPaymentId: `cap_${orderId}`,
    amount: total,
    currency: "USD",
    methodType: provider === "PAYPAL" ? "paypal" : "card",
  });
  await prisma.order.update({ where: { id: orderId }, data: { paidAt } });
}

describe("analytics", () => {
  it("reports verified paid orders only, nets out refunds, and breaks sales down", async () => {
    const tee = await createProduct({ basePrice: 4000, variants: [{ stock: 20 }] });
    const hoodie = await createProduct({ basePrice: 9000, variants: [{ stock: 20 }] });
    await categorize(tee.id, "t-shirts");
    await categorize(hoodie.id, "hoodies");
    const collection = await prisma.collection.create({
      data: {
        name: "Archive Drop",
        slug: "archive-drop",
        products: { create: [{ productId: hoodie.id }] },
      },
    });
    await prisma.discount.create({
      data: { code: "TEN", type: "FIXED_AMOUNT", value: 1000, currency: "USD" },
    });

    const now = new Date();
    const earlier = new Date(now.getTime() - 40 * 86_400_000);

    // A repeat customer: paid 40 days ago (outside the range) and again now.
    const first = await placeOrder([{ variantId: tee.variants[0]!.id, quantity: 1 }], {
      email: "repeat@example.com",
    });
    await pay(first.id, first.total, "STRIPE", earlier);
    const second = await placeOrder([{ variantId: tee.variants[0]!.id, quantity: 2 }], {
      email: "repeat@example.com",
    });
    await pay(second.id, second.total, "STRIPE");

    // A new customer with a code and a hoodie, paid by PayPal, partly refunded.
    const third = await placeOrder(
      [
        { variantId: hoodie.variants[0]!.id, quantity: 1 },
        { variantId: tee.variants[0]!.id, quantity: 1 },
      ],
      { email: "new@example.com", discountCode: "TEN" },
    );
    await pay(third.id, third.total, "PAYPAL");
    const refund = await recordRefund({
      orderId: third.id,
      amount: 2000,
      providerRefundId: "re_1",
      status: "PENDING",
      actor: system,
    });
    await markRefundSucceeded("re_1");
    // A chargeback reversal on the repeat customer's order.
    await recordRefund({
      orderId: second.id,
      amount: 500,
      reason: REVERSAL_REASON,
      providerRefundId: "rev_1",
      status: "SUCCEEDED",
      actor: system,
    });

    // Unpaid and failed checkouts never count.
    await placeOrder([{ variantId: hoodie.variants[0]!.id, quantity: 3 }], {
      email: "unpaid@example.com",
    });

    const { discountTotal } = await prisma.order.findUniqueOrThrow({
      where: { id: third.id },
      select: { discountTotal: true },
    });
    const range = parseAnalyticsRange({ preset: "30d" }, now);
    const data = await loadAnalytics(range);
    const gross = second.total + third.total;

    expect(data.summary).toMatchObject({
      orders: 2,
      gross,
      refunded: 2500,
      net: gross - 2500,
      averageOrderValue: Math.round(gross / 2),
      units: 4,
      codeDiscounts: discountTotal,
      refundsIssued: 2500,
      customers: { buyers: 2, returning: 1, new: 1 },
    });
    expect(data.series.reduce((sum, point) => sum + point.gross, 0)).toBe(gross);
    expect(data.series).toHaveLength(30);

    expect(data.bestSellers.map((category) => category.slug)).toEqual(["t-shirts", "hoodies"]);
    expect(data.bestSellers[0]!.products[0]).toMatchObject({ id: tee.id, units: 3 });
    expect(data.bestSellers[1]!.products[0]).toMatchObject({ id: hoodie.id, units: 1 });
    expect(data.collections).toEqual([
      expect.objectContaining({ slug: collection.slug, orders: 1, units: 1 }),
    ]);
    expect(data.discounts).toEqual([
      expect.objectContaining({ code: "TEN", orders: 1, discount: discountTotal }),
    ]);
    expect(data.payments.map((row) => [row.provider, row.payments])).toEqual(
      expect.arrayContaining([
        ["STRIPE", 1],
        ["PAYPAL", 1],
      ]),
    );
    expect(data.refunds).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ provider: "PAYPAL", reversal: false, amount: 2000 }),
        expect.objectContaining({ provider: "STRIPE", reversal: true, amount: 500 }),
      ]),
    );
    void refund;

    // No personal data anywhere in the report or its exports.
    const everything = [
      JSON.stringify(data),
      ...(
        [
          "summary",
          "revenue",
          "products",
          "collections",
          "discounts",
          "payments",
          "refunds",
          "low-stock",
        ] as const
      ).map((report) => analyticsCsv(data, report)),
    ].join("\n");
    expect(everything).not.toMatch(/@example\.com|Shopper|Test Street/);
    expect(analyticsCsv(data, "summary")).toContain(
      `net_revenue,${((gross - 2500) / 100).toFixed(2)}`,
    );
  });

  it("reports an empty period honestly", async () => {
    const data = await loadAnalytics(parseAnalyticsRange({ preset: "7d" }));
    expect(data.summary).toMatchObject({ orders: 0, gross: 0, net: 0, averageOrderValue: 0 });
    expect(data.series).toHaveLength(7);
    expect(data.series.every((point) => point.orders === 0)).toBe(true);
  });
});
