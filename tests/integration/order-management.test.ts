import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as AuthConfigModule from "@/lib/auth/config";
import type { AdminAuthConfig } from "@/lib/auth/config";
import type * as NextServerModule from "next/server";

/**
 * Order management against the real database: the fulfillment workflow,
 * shipments, cancellation, notes, history, the outbox, list/export, and
 * the admin actions' authorization.
 */
const h = vi.hoisted(() => ({
  auth: null as AdminAuthConfig | null,
  cookies: new Map<string, string>(),
}));
vi.mock("@/lib/auth/config", async (importOriginal) => ({
  ...(await importOriginal<typeof AuthConfigModule>()),
  getAdminAuthConfig: () => h.auth,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookies.has(name) ? { name, value: h.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void h.cookies.set(name, value),
    delete: (name: string) => void h.cookies.delete(name),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.90", "user-agent": "vitest" }),
  draftMode: async () => ({ isEnabled: false }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServerModule>()),
  connection: async () => {},
}));
vi.mock("next/cache", () => ({
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

const { credentialFingerprint } = await import("@/lib/auth/config");
const { ADMIN_COOKIE_NAME, sealSessionToken } = await import("@/lib/auth/session-cookie");
const { createAdminSession } = await import("@/lib/services/admin-sessions");
const { prisma } = await import("@/lib/db/prisma");
const fulfillment = await import("@/lib/services/fulfillment");
const { cancelOrder, markOrderPaid, recordPaymentAttempt } = await import("@/lib/services/orders");
const outbox = await import("@/lib/services/outbox");
const adminOrders = await import("@/lib/services/admin-orders");
const actions = await import("@/lib/actions/admin-orders");
const { parseOrderFilters } = await import("@/lib/validations/admin-orders");
const { buildOrderTimeline } = await import("@/lib/admin/order-timeline");
const { createProduct, placeOrder, variantState } = await import("./factories");

const system = { actorType: "SYSTEM" as const };

beforeEach(() => {
  h.cookies.clear();
  h.auth = null;
});

async function signIn(role: "OWNER" | "ADMIN" | "STAFF") {
  h.auth = {
    email: "owner@vv.test",
    passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
    secret: "integration-orders-secret-0123456789abcdef",
    sessionVersion: "1",
  };
  const admin = await prisma.adminUser.create({
    data: {
      email: `${role.toLowerCase()}-${Date.now()}-${Math.random()}@vv.test`,
      name: `${role} person`,
      passwordHash: "x",
      role,
    },
  });
  const { token } = await createAdminSession(admin.id, {
    fingerprint: credentialFingerprint(h.auth),
  });
  h.cookies.set(ADMIN_COOKIE_NAME, await sealSessionToken(token, h.auth.secret));
  return admin;
}

async function paidOrder(options: { stock?: number; quantity?: number; email?: string } = {}) {
  const product = await createProduct({
    basePrice: 5000,
    variants: [{ stock: options.stock ?? 5 }],
  });
  const variantId = product.variants[0]?.id ?? "";
  const order = await placeOrder([{ variantId, quantity: options.quantity ?? 2 }], {
    email: options.email,
  });
  const providerReference = `cs_test_${order.id}`;
  await recordPaymentAttempt({ orderId: order.id, provider: "STRIPE", providerReference });
  await markOrderPaid({
    provider: "STRIPE",
    providerReference,
    providerPaymentId: `pi_${order.id}`,
    amount: order.total,
    currency: "USD",
  });
  return { order, variantId };
}

const toPacked = async (orderId: string) => {
  await fulfillment.markProcessing({ orderId, actor: system });
  await fulfillment.markPacked({ orderId, actor: system });
};

/** Fulfillment-related outbox events (the payment's own `order.paid` event is left out). */
const outboxOf = (orderId: string) =>
  prisma.outboxEvent.findMany({
    where: { orderId, type: { not: "order.paid" } },
    orderBy: { createdAt: "asc" },
  });

describe("fulfillment workflow", () => {
  it("walks paid → processing → packed → shipment → shipped → delivered with full history", async () => {
    const { order } = await paidOrder();
    await fulfillment.markProcessing({ orderId: order.id, actor: system, expected: "UNFULFILLED" });
    await fulfillment.markPacked({ orderId: order.id, actor: system, expected: "PROCESSING" });

    const shipment = await fulfillment.createShipment({
      orderId: order.id,
      actor: system,
      carrierCode: "ups",
      trackingNumber: "1Z999AA10123456784",
    });
    expect(shipment).toMatchObject({
      status: "PENDING",
      carrier: "UPS",
      trackingUrl: "https://www.ups.com/track?tracknum=1Z999AA10123456784",
    });
    // A valid shipment queues exactly one tracking notification, in the same transaction.
    const created = await outboxOf(order.id);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      type: "shipment.created",
      status: "PENDING",
      aggregateId: shipment.id,
      payload: expect.objectContaining({
        trackingNumber: "1Z999AA10123456784",
        email: "shopper@example.com",
      }),
    });

    await fulfillment.markShipped({ orderId: order.id, actor: system, expected: "PACKED" });
    await fulfillment.markDelivered({ orderId: order.id, actor: system, expected: "SHIPPED" });

    const saved = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { shipments: true, statusHistory: { orderBy: { createdAt: "asc" } } },
    });
    expect(saved).toMatchObject({
      status: "COMPLETED",
      paymentStatus: "PAID",
      fulfillmentStatus: "DELIVERED",
    });
    expect(saved.shipments[0]).toMatchObject({ status: "DELIVERED" });
    expect(saved.shipments[0]?.shippedAt).toBeInstanceOf(Date);
    const steps = saved.statusHistory
      .filter((entry) => entry.kind === "FULFILLMENT")
      .map((entry) => entry.toStatus);
    expect(steps).toEqual(["PROCESSING", "PACKED", "SHIPPED", "DELIVERED"]);
    expect(
      saved.statusHistory.filter((entry) => entry.kind === "SHIPMENT").map((e) => e.toStatus),
    ).toEqual(["PENDING", "SHIPPED", "DELIVERED"]);
    expect((await outboxOf(order.id)).map((event) => event.type)).toEqual([
      "shipment.created",
      "shipment.shipped",
      "shipment.delivered",
      "review.invitation",
    ]);
    // The review invitation waits for the configured delay after delivery (7 days by default).
    const invitation = (await outboxOf(order.id)).at(-1)!;
    expect(invitation.availableAt.getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 60 * 60_000);
  });

  it("refuses to fulfil without a verified payment and never touches payment status", async () => {
    const product = await createProduct();
    const order = await placeOrder([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    await expect(
      fulfillment.markProcessing({ orderId: order.id, actor: system }),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentStatus: "UNPAID",
      fulfillmentStatus: "UNFULFILLED",
    });
  });

  it("validates transitions and refuses stale screens", async () => {
    const { order } = await paidOrder();
    await expect(
      fulfillment.markPacked({ orderId: order.id, actor: system }),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await fulfillment.markProcessing({ orderId: order.id, actor: system });
    // Another tab still thinks it's unfulfilled and tries to pack.
    await expect(
      fulfillment.markPacked({ orderId: order.id, actor: system, expected: "UNFULFILLED" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await fulfillment.markPacked({ orderId: order.id, actor: system });
    await expect(
      fulfillment.markShipped({ orderId: order.id, actor: system }),
    ).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
      message: expect.stringMatching(/Create the shipment/),
    });
  });

  it("makes repeated steps no-ops, even when they race", async () => {
    const { order } = await paidOrder();
    await fulfillment.markProcessing({ orderId: order.id, actor: system });
    const results = await Promise.all([
      fulfillment.markPacked({ orderId: order.id, actor: system }),
      fulfillment.markPacked({ orderId: order.id, actor: system }),
      fulfillment.markPacked({ orderId: order.id, actor: system }),
    ]);
    expect(results.filter((result) => result.changed)).toHaveLength(1);
    expect(
      await prisma.orderStatusHistory.count({
        where: { orderId: order.id, kind: "FULFILLMENT", toStatus: "PACKED" },
      }),
    ).toBe(1);

    // Two people create the shipment at once: one parcel, one notification.
    const attempts = await Promise.allSettled([
      fulfillment.createShipment({
        orderId: order.id,
        actor: system,
        carrierCode: "dhl",
        trackingNumber: "JD0001",
      }),
      fulfillment.createShipment({
        orderId: order.id,
        actor: system,
        carrierCode: "dhl",
        trackingNumber: "JD0001",
      }),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    const rejected = attempts.find((attempt) => attempt.status === "rejected");
    expect(rejected && rejected.status === "rejected" ? rejected.reason : null).toMatchObject({
      code: "CONFLICT",
    });
    expect(await prisma.shipment.count({ where: { orderId: order.id } })).toBe(1);
    expect(
      await prisma.outboxEvent.count({ where: { orderId: order.id, type: "shipment.created" } }),
    ).toBe(1);

    await fulfillment.markShipped({ orderId: order.id, actor: system });
    expect(await fulfillment.markShipped({ orderId: order.id, actor: system })).toEqual({
      changed: false,
      fulfillmentStatus: "SHIPPED",
    });
    expect(
      await prisma.outboxEvent.count({ where: { orderId: order.id, type: "shipment.shipped" } }),
    ).toBe(1);
  });

  it("validates shipment details and edits tracking with history", async () => {
    const { order } = await paidOrder();
    await toPacked(order.id);
    const base = { orderId: order.id, actor: system };
    await expect(
      fulfillment.createShipment({ ...base, carrierCode: "pigeon", trackingNumber: "ABC123" }),
    ).rejects.toMatchObject({ code: "VALIDATION", details: { field: "carrierCode" } });
    await expect(
      fulfillment.createShipment({ ...base, carrierCode: "other", trackingNumber: "ABC123" }),
    ).rejects.toMatchObject({ details: { field: "carrierName" } });
    await expect(
      fulfillment.createShipment({ ...base, carrierCode: "ups", trackingNumber: "<script>" }),
    ).rejects.toMatchObject({ details: { field: "trackingNumber" } });
    await expect(
      fulfillment.createShipment({
        ...base,
        carrierCode: "other",
        carrierName: "Local Courier",
        trackingNumber: "LC-100",
        trackingUrl: "javascript:alert(1)",
      }),
    ).rejects.toMatchObject({ details: { field: "trackingUrl" } });

    const shipment = await fulfillment.createShipment({
      ...base,
      carrierCode: "other",
      carrierName: "Local Courier",
      trackingNumber: "LC-100",
    });
    expect(shipment).toMatchObject({ carrier: "Local Courier", trackingUrl: null });

    const same = await fulfillment.updateShipmentTracking({
      shipmentId: shipment.id,
      actor: system,
      carrierCode: "other",
      carrierName: "Local Courier",
      trackingNumber: "LC-100",
    });
    expect(same.changed).toBe(false);

    const edited = await fulfillment.updateShipmentTracking({
      shipmentId: shipment.id,
      actor: system,
      carrierCode: "usps",
      trackingNumber: "9400111899223197428490",
    });
    expect(edited.shipment).toMatchObject({
      carrier: "USPS",
      trackingUrl: expect.stringContaining("9400111899223197428490"),
    });
    const note = await prisma.orderStatusHistory.findFirstOrThrow({
      where: { orderId: order.id, kind: "SHIPMENT", note: { startsWith: "Tracking edited" } },
    });
    expect(note.note).toMatch(/LC-100 → 9400111899223197428490/);
    expect(
      await prisma.outboxEvent.count({
        where: { orderId: order.id, type: "shipment.tracking_updated" },
      }),
    ).toBe(1);
  });

  it("returns once and restocks only when asked", async () => {
    const { order, variantId } = await paidOrder({ stock: 5, quantity: 1 });
    await toPacked(order.id);
    await fulfillment.createShipment({
      orderId: order.id,
      actor: system,
      carrierCode: "ups",
      trackingNumber: "1ZRET1",
    });
    await fulfillment.markShipped({ orderId: order.id, actor: system });
    expect(await variantState(variantId)).toEqual({ stock: 4, reservedStock: 0 });
    await fulfillment.markReturned({ orderId: order.id, actor: system, restock: true });
    await fulfillment.markReturned({ orderId: order.id, actor: system, restock: true });
    expect(await variantState(variantId)).toEqual({ stock: 5, reservedStock: 0 });
    expect(await prisma.shipment.findFirstOrThrow({ where: { orderId: order.id } })).toMatchObject({
      status: "RETURNED",
    });
  });
});

describe("cancellation", () => {
  it("cancels a packed order, voids its unshipped label, restocks, and queues a notice", async () => {
    const { order, variantId } = await paidOrder({ stock: 5, quantity: 2 });
    await toPacked(order.id);
    const shipment = await fulfillment.createShipment({
      orderId: order.id,
      actor: system,
      carrierCode: "fedex",
      trackingNumber: "794698765432",
    });
    await cancelOrder({ orderId: order.id, reason: "Customer changed their mind", actor: system });

    expect(await prisma.shipment.findUniqueOrThrow({ where: { id: shipment.id } })).toMatchObject({
      status: "CANCELLED",
    });
    expect(await variantState(variantId)).toEqual({ stock: 5, reservedStock: 0 });
    expect((await outboxOf(order.id)).map((event) => event.type)).toEqual([
      "shipment.created",
      "order.cancelled",
    ]);
    // Cancelled orders can't be fulfilled any further.
    await expect(
      fulfillment.markShipped({ orderId: order.id, actor: system }),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("won't cancel once shipped; expired checkouts don't notify anyone", async () => {
    const { order } = await paidOrder();
    await toPacked(order.id);
    await fulfillment.createShipment({
      orderId: order.id,
      actor: system,
      carrierCode: "ups",
      trackingNumber: "1ZSHIP1",
    });
    await fulfillment.markShipped({ orderId: order.id, actor: system });
    await expect(
      cancelOrder({ orderId: order.id, reason: "Too late", actor: system }),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });

    const product = await createProduct();
    const unpaid = await placeOrder([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    await cancelOrder({ orderId: unpaid.id, reason: "Checkout expired", actor: system });
    expect(await prisma.outboxEvent.count({ where: { orderId: unpaid.id } })).toBe(0);
  });
});

describe("order line prices", () => {
  it("are immutable at the database level", async () => {
    const { order } = await paidOrder();
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
    await expect(
      prisma.orderItem.update({ where: { id: item.id }, data: { unitPrice: 1 } }),
    ).rejects.toThrow(/immutable/);
    await expect(
      prisma.orderItem.update({ where: { id: item.id }, data: { lineTotal: { increment: 100 } } }),
    ).rejects.toThrow(/immutable/);
    // Unrelated columns (e.g. the product link on product deletion) still update.
    await prisma.orderItem.update({ where: { id: item.id }, data: { imageUrl: null } });
    expect((await prisma.orderItem.findUniqueOrThrow({ where: { id: item.id } })).unitPrice).toBe(
      item.unitPrice,
    );
  });
});

describe("outbox delivery", () => {
  async function queued() {
    const { order } = await paidOrder();
    await toPacked(order.id);
    await fulfillment.createShipment({
      orderId: order.id,
      actor: system,
      carrierCode: "ups",
      trackingNumber: `1ZOUT${order.orderNumber}`,
    });
    return order;
  }

  it("leaves events queued while no handler is registered", async () => {
    const order = await queued();
    expect(await outbox.processOutbox()).toEqual({
      claimed: 0,
      processed: 0,
      retried: 0,
      failed: 0,
    });
    expect((await outboxOf(order.id))[0]).toMatchObject({ status: "PENDING", attempts: 0 });
  });

  it("delivers each event once, even with concurrent workers", async () => {
    const order = await queued();
    const delivered: string[] = [];
    const handlers = {
      "shipment.created": async (event: { id: string }) => {
        delivered.push(event.id);
        await new Promise((resolve) => setTimeout(resolve, 20));
      },
    };
    const [first, second] = await Promise.all([
      outbox.processOutbox({ handlers }),
      outbox.processOutbox({ handlers }),
    ]);
    expect(first.processed + second.processed).toBe(1);
    expect(delivered).toHaveLength(1);
    expect((await outboxOf(order.id))[0]).toMatchObject({ status: "PROCESSED", attempts: 1 });
    expect(await outbox.processOutbox({ handlers })).toMatchObject({ claimed: 0 });
  });

  it("retries failures with backoff and gives up after the limit", async () => {
    const order = await queued();
    const failing = {
      "shipment.created": async () => {
        throw new Error("Resend is down");
      },
    };
    const start = new Date();
    expect(await outbox.processOutbox({ handlers: failing, now: start })).toMatchObject({
      retried: 1,
    });
    const [event] = await outboxOf(order.id);
    expect(event).toMatchObject({ status: "PENDING", attempts: 1, lastError: "Resend is down" });
    expect(event!.availableAt.getTime()).toBeGreaterThan(start.getTime());
    // Not due yet: nothing claimed.
    expect(await outbox.processOutbox({ handlers: failing, now: start })).toMatchObject({
      claimed: 0,
    });

    let now = start;
    for (let attempt = 2; attempt <= 8; attempt += 1) {
      now = new Date(now.getTime() + 7 * 60 * 60_000);
      await outbox.processOutbox({ handlers: failing, now });
    }
    expect((await outboxOf(order.id))[0]).toMatchObject({ status: "FAILED", attempts: 8 });
  });
});

describe("admin list, export, and timeline", () => {
  it("filters, searches, sorts, and exports", async () => {
    const email = `list-${Date.now()}@example.com`;
    const shipped = await paidOrder({ email, quantity: 1 });
    await toPacked(shipped.order.id);
    await fulfillment.createShipment({
      orderId: shipped.order.id,
      actor: system,
      carrierCode: "ups",
      trackingNumber: "1ZFINDME0001",
    });
    const paid = await paidOrder({ email, quantity: 3 });

    const byTracking = await adminOrders.listOrdersForAdmin(parseOrderFilters({ q: "findme0001" }));
    expect(byTracking.items.map((item) => item.id)).toEqual([shipped.order.id]);
    expect(byTracking.items[0]).toMatchObject({
      stage: "PACKED",
      paymentProvider: "STRIPE",
      shipment: { status: "PENDING", trackingNumber: "1ZFINDME0001" },
    });

    const packed = await adminOrders.listOrdersForAdmin(
      parseOrderFilters({ q: email, stage: "PACKED" }),
    );
    expect(packed.items.map((item) => item.id)).toEqual([shipped.order.id]);
    const awaiting = await adminOrders.listOrdersForAdmin(
      parseOrderFilters({ q: email, stage: "PAID" }),
    );
    expect(awaiting.items.map((item) => item.id)).toEqual([paid.order.id]);

    const byTotal = await adminOrders.listOrdersForAdmin(
      parseOrderFilters({ q: email, sort: "total", dir: "asc" }),
    );
    expect(byTotal.items.map((item) => item.id)).toEqual([shipped.order.id, paid.order.id]);
    const byName = await adminOrders.listOrdersForAdmin(parseOrderFilters({ q: "test shopper" }));
    expect(byName.total).toBeGreaterThanOrEqual(2);

    const { csv, count } = await adminOrders.exportOrdersCsv(parseOrderFilters({ q: email }));
    expect(count).toBe(2);
    const [header, ...rows] = csv.trim().split("\r\n");
    expect(header).toMatch(/^order_number,placed_at,customer,email/);
    expect(rows.join("\n")).toContain("1ZFINDME0001");

    const detail = await adminOrders.exportOrderCsv(paid.order.id);
    expect(detail!.csv).toContain("unit_price");
    expect(detail!.csv.split("\r\n").filter(Boolean)).toHaveLength(1 + 1 + 6);
  });

  it("neutralises spreadsheet formulas in exported values", async () => {
    const { order } = await paidOrder();
    const email = `=cmd-${order.id}@example.com`;
    // Whatever is stored (imported data, old rows), the export can't run formulas.
    await prisma.order.update({ where: { id: order.id }, data: { email } });
    const { csv } = await adminOrders.exportOrdersCsv(parseOrderFilters({ q: email }));
    expect(csv).toContain(`'${email}`);
  });

  it("builds a timeline from history, notes, and queued notifications", async () => {
    const admin = await prisma.adminUser.create({
      data: { email: `tl-${Date.now()}@vv.test`, name: "Sam", passwordHash: "x" },
    });
    const { order } = await paidOrder();
    await toPacked(order.id);
    await fulfillment.createShipment({
      orderId: order.id,
      actor: system,
      carrierCode: "ups",
      trackingNumber: "1ZTIMELINE",
    });
    await fulfillment.addOrderNote({
      orderId: order.id,
      body: "Gift wrap requested",
      adminUserId: admin.id,
    });
    const detail = await adminOrders.getOrderForAdmin(order.id);
    const timeline = buildOrderTimeline(detail!, {
      formatMoney: (amount) => String(amount),
      hasHandler: () => false,
    });
    const titles = timeline.map((entry) => entry.title);
    expect(titles).toEqual(
      expect.arrayContaining([
        "Order placed",
        "Payment: Unpaid → Paid",
        "Fulfillment: Processing → Packed",
        "Shipment: Label created",
        "Internal note",
        "Tracking notification: queued (no delivery handler)",
      ]),
    );
    expect(timeline.find((entry) => entry.kind === "note")).toMatchObject({
      detail: "Gift wrap requested",
      actor: "Sam",
    });
  });
});

describe("admin actions", () => {
  it("require a session, validate input, and audit changes", async () => {
    const { order } = await paidOrder();
    expect(await actions.markProcessingAction({ orderId: order.id })).toMatchObject({
      ok: false,
      code: "UNAUTHORIZED",
    });

    const staff = await signIn("STAFF");
    expect(await actions.markProcessingAction({ orderId: "not valid!" })).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect(
      await actions.markProcessingAction({ orderId: order.id, expected: "UNFULFILLED" }),
    ).toMatchObject({ ok: true, data: { changed: true } });
    expect(
      await actions.markPackedAction({ orderId: order.id, expected: "UNFULFILLED" }),
    ).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(
      await actions.markPackedAction({ orderId: order.id, expected: "PROCESSING" }),
    ).toMatchObject({
      ok: true,
    });
    const created = await actions.createShipmentAction({
      orderId: order.id,
      carrierCode: "ups",
      trackingNumber: "1ZACTION01",
      trackingUrl: "",
    });
    expect(created).toMatchObject({ ok: true });
    expect(
      await actions.createShipmentAction({
        orderId: order.id,
        carrierCode: "ups",
        trackingNumber: "1ZACTION01",
      }),
    ).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(
      await actions.addOrderNoteAction({ orderId: order.id, body: "Packed by Sam" }),
    ).toMatchObject({ ok: true });

    // Staff can fulfil but not cancel or refund.
    expect(
      await actions.cancelOrderAction({ orderId: order.id, reason: "Not allowed", refund: true }),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });

    const audits = await prisma.adminAuditLog.findMany({
      where: { adminUserId: staff.id, entityId: order.id },
      select: { action: true },
      orderBy: { createdAt: "asc" },
    });
    expect(audits.map((entry) => entry.action)).toEqual([
      "order.processing",
      "order.packed",
      "order.shipment.create",
      "order.note",
    ]);
    const shipment = await prisma.shipment.findFirstOrThrow({ where: { orderId: order.id } });
    expect(shipment.createdById).toBe(staff.id);
  });

  it("lets owners cancel with a provider refund in one step", async () => {
    const { order } = await paidOrder();
    await signIn("OWNER");
    // The fake order has no live provider: the cancel stands and the refund failure is reported.
    const result = await actions.cancelOrderAction({
      orderId: order.id,
      reason: "Out of stock at the warehouse",
      refund: true,
    });
    expect(result).toMatchObject({ ok: true, data: { changed: true } });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: "CANCELLED",
      requiresAttention: true,
    });
  });
});
