import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/prisma";
import {
  cancelOrder,
  expireStaleOrders,
  markOrderPaid,
  markPaymentFailed,
  markRefundSucceeded,
  recordPaymentAttempt,
  recordRefund,
} from "@/lib/services/orders";
import {
  createShipment,
  markDelivered,
  markPacked,
  markProcessing,
  markReturned,
  markShipped,
} from "@/lib/services/fulfillment";

import { createProduct, placeOrder, variantState } from "./factories";

const system = { actorType: "SYSTEM" as const };

/** Processing → packed → shipment → shipped, as staff would. */
async function ship(orderId: string, trackingNumber = "TRK0001") {
  await markProcessing({ orderId, actor: system });
  await markPacked({ orderId, actor: system });
  await createShipment({ orderId, actor: system, carrierCode: "ups", trackingNumber });
  await markShipped({ orderId, actor: system });
}

async function paidOrder(stock = 5, quantity = 2) {
  const product = await createProduct({ basePrice: 5000, variants: [{ stock }] });
  const variantId = product.variants[0]?.id ?? "";
  const order = await placeOrder([{ variantId, quantity }]);
  const providerReference = `cs_test_${order.id}`;
  await recordPaymentAttempt({ orderId: order.id, provider: "STRIPE", providerReference });
  await markOrderPaid({
    provider: "STRIPE",
    providerReference,
    amount: order.total,
    currency: "USD",
  });
  return { order, variantId, providerReference };
}

describe("markOrderPaid", () => {
  it("confirms the order, converts the hold into a sale, and is idempotent", async () => {
    const product = await createProduct({ basePrice: 5000, variants: [{ stock: 5 }] });
    const variantId = product.variants[0]?.id ?? "";
    const order = await placeOrder([{ variantId, quantity: 2 }]);
    await recordPaymentAttempt({
      orderId: order.id,
      provider: "STRIPE",
      providerReference: "cs_1",
    });

    const input = {
      provider: "STRIPE" as const,
      providerReference: "cs_1",
      providerPaymentId: "pi_1",
      amount: order.total,
      currency: "USD",
    };
    const results = await Promise.all([markOrderPaid(input), markOrderPaid(input)]);
    expect(results.filter((result) => !result.alreadyProcessed)).toHaveLength(1);
    expect((await markOrderPaid(input)).alreadyProcessed).toBe(true);

    const saved = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { reservations: true, statusHistory: true, cart: true },
    });
    expect(saved).toMatchObject({
      status: "CONFIRMED",
      paymentStatus: "PAID",
      requiresAttention: false,
    });
    expect(saved.paidAt).not.toBeNull();
    expect(saved.reservations.every((reservation) => reservation.status === "CONSUMED")).toBe(true);
    expect(saved.cart?.status).toBe("CONVERTED");
    expect(await variantState(variantId)).toEqual({ stock: 3, reservedStock: 0 });
    expect(
      await prisma.inventoryAdjustment.count({ where: { orderId: order.id, reason: "SALE" } }),
    ).toBe(1);
  });

  it("flags an amount mismatch instead of silently accepting it", async () => {
    const product = await createProduct({ variants: [{ stock: 2 }] });
    const order = await placeOrder([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    await recordPaymentAttempt({
      orderId: order.id,
      provider: "PAYPAL",
      providerReference: "pp_1",
    });

    const result = await markOrderPaid({
      provider: "PAYPAL",
      providerReference: "pp_1",
      amount: 1,
      currency: "USD",
    });
    expect(result.requiresAttention).toBe(true);
    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved.attentionReason).toMatch(/Captured 1 USD/);
  });

  it("accepts a late payment after expiry when stock still exists, flagging it", async () => {
    const product = await createProduct({ variants: [{ stock: 3 }] });
    const variantId = product.variants[0]?.id ?? "";
    const order = await placeOrder([{ variantId, quantity: 1 }], {
      now: new Date(Date.now() - 3_600_000),
    });
    await recordPaymentAttempt({
      orderId: order.id,
      provider: "STRIPE",
      providerReference: "cs_late",
    });

    expect(await expireStaleOrders()).toBe(1);
    expect(await variantState(variantId)).toEqual({ stock: 3, reservedStock: 0 });

    const result = await markOrderPaid({
      provider: "STRIPE",
      providerReference: "cs_late",
      amount: order.total,
      currency: "USD",
    });
    expect(result.requiresAttention).toBe(true);
    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID" });
    expect(await variantState(variantId)).toEqual({ stock: 2, reservedStock: 0 });
  });

  it("records failed attempts without closing the order", async () => {
    const product = await createProduct();
    const order = await placeOrder([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    await recordPaymentAttempt({
      orderId: order.id,
      provider: "STRIPE",
      providerReference: "cs_fail",
    });
    await markPaymentFailed({
      provider: "STRIPE",
      providerReference: "cs_fail",
      reason: "card_declined",
    });

    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved).toMatchObject({ status: "PENDING", paymentStatus: "FAILED" });
  });
});

describe("expiry and cancellation", () => {
  it("expires stale checkouts, freeing stock and discount uses", async () => {
    const product = await createProduct({ variants: [{ stock: 2 }] });
    const variantId = product.variants[0]?.id ?? "";
    await prisma.discount.create({
      data: { code: "LIMITED", type: "PERCENTAGE", value: 10, usageLimit: 1 },
    });
    await placeOrder([{ variantId, quantity: 2 }], {
      discountCode: "LIMITED",
      now: new Date(Date.now() - 3_600_000),
    });

    expect(await expireStaleOrders()).toBe(1);
    expect(await variantState(variantId)).toEqual({ stock: 2, reservedStock: 0 });
    expect(
      (await prisma.discount.findUniqueOrThrow({ where: { code: "LIMITED" } })).usageCount,
    ).toBe(0);
    expect(await prisma.inventoryReservation.count({ where: { status: "EXPIRED" } })).toBe(1);
  });

  it("restocks a paid order on cancellation and asks for a refund", async () => {
    const { order, variantId } = await paidOrder(5, 2);
    await cancelOrder({ orderId: order.id, reason: "Customer request", actor: system });

    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved).toMatchObject({ status: "CANCELLED", requiresAttention: true });
    expect(saved.attentionReason).toMatch(/refund/i);
    expect(await variantState(variantId)).toEqual({ stock: 5, reservedStock: 0 });
  });

  it("refuses to cancel shipped orders", async () => {
    const { order } = await paidOrder();
    await ship(order.id, "T1T1");
    await expect(
      cancelOrder({ orderId: order.id, reason: "x", actor: system }),
    ).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
  });
});

describe("fulfillment (independent from payment)", () => {
  it("won't fulfil an unpaid order", async () => {
    const product = await createProduct();
    const order = await placeOrder([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    await expect(markProcessing({ orderId: order.id, actor: system })).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
  });

  it("moves processing → packed → shipped → delivered and completes the order", async () => {
    const { order } = await paidOrder();
    await ship(order.id, "TRK1");
    await expect(markPacked({ orderId: order.id, actor: system })).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
    await markDelivered({ orderId: order.id, actor: system });

    const saved = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { shipments: true },
    });
    expect(saved).toMatchObject({
      status: "COMPLETED",
      paymentStatus: "PAID",
      fulfillmentStatus: "DELIVERED",
    });
    expect(saved.shipments[0]).toMatchObject({ status: "DELIVERED", trackingNumber: "TRK1" });
  });

  it("restocks on return when requested", async () => {
    const { order, variantId } = await paidOrder(5, 1);
    await ship(order.id);
    await markDelivered({ orderId: order.id, actor: system });
    await markReturned({ orderId: order.id, actor: system, restock: true });
    expect(await variantState(variantId)).toEqual({ stock: 5, reservedStock: 0 });
  });
});

describe("refunds", () => {
  it("tracks partial and full refunds and never over-refunds", async () => {
    const { order } = await paidOrder();
    await recordRefund({
      orderId: order.id,
      amount: 1000,
      actor: system,
      providerRefundId: "re_1",
    });
    let saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved).toMatchObject({ paymentStatus: "PARTIALLY_REFUNDED", amountRefunded: 1000 });

    // Same provider refund id is a no-op.
    await recordRefund({
      orderId: order.id,
      amount: 1000,
      actor: system,
      providerRefundId: "re_1",
    });
    await expect(
      recordRefund({ orderId: order.id, amount: order.total, actor: system }),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    await recordRefund({ orderId: order.id, amount: order.total - 1000, actor: system });
    saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved).toMatchObject({ paymentStatus: "REFUNDED", amountRefunded: order.total });
    expect(saved.fulfillmentStatus).toBe("UNFULFILLED");
  });

  it("counts pending refunds against the refundable amount and completes them by webhook", async () => {
    const { order } = await paidOrder();
    await recordRefund({
      orderId: order.id,
      amount: order.total,
      actor: system,
      providerRefundId: "re_async",
      status: "PENDING",
    });
    await expect(
      recordRefund({ orderId: order.id, amount: 1, actor: system }),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    expect((await markRefundSucceeded("re_async")).changed).toBe(true);
    expect((await markRefundSucceeded("re_async")).changed).toBe(false);
    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved.paymentStatus).toBe("REFUNDED");
  });
});
