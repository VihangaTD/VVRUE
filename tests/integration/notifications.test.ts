import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as EnvModule from "@/lib/env";
import type * as NextServerModule from "next/server";

/**
 * Transactional email against the real database with a fake Resend client:
 * which events send which emails, idempotency, retries of transient and
 * permanent failures, delivery status webhooks, and the sender check.
 */
const h = vi.hoisted(() => {
  process.env.RESEND_API_KEY = "re_integration_test_key_0123456789";
  process.env.EMAIL_FROM = "vv <orders@vv-mail.test>";
  process.env.ADMIN_NOTIFICATION_EMAIL = "owner@vv.test";
  process.env.NEXT_PUBLIC_SITE_URL = "https://shop.vv.test";
  return {
    sent: [] as Array<{ payload: Record<string, unknown>; idempotencyKey?: string }>,
    failNext: [] as Array<{ name: string; statusCode: number; message: string }>,
    domains: [] as Array<{ name: string; status: string; region: string }>,
    domainError: null as null | { name: string; message: string },
    seq: 0,
  };
});

// lib/env is already loaded by the integration setup; give this file email settings.
vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return {
    ...actual,
    env: {
      ...actual.env,
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      EMAIL_FROM: process.env.EMAIL_FROM,
      ADMIN_NOTIFICATION_EMAIL: process.env.ADMIN_NOTIFICATION_EMAIL,
      NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
      REVIEW_TOKEN_SECRET: "integration-review-token-secret-0123456789",
    },
  };
});
vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (payload: Record<string, unknown>, options?: { idempotencyKey?: string }) => {
        const failure = h.failNext.shift();
        if (failure) return { data: null, error: failure };
        h.sent.push({ payload, idempotencyKey: options?.idempotencyKey });
        return { data: { id: `email_${++h.seq}` }, error: null };
      },
    };
    domains = {
      list: async () =>
        h.domainError
          ? { data: null, error: h.domainError }
          : { data: { data: h.domains }, error: null },
    };
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
  headers: async () => new Headers({ "user-agent": "vitest" }),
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

const { prisma } = await import("@/lib/db/prisma");
const {
  markOrderPaid,
  markPaymentFailed,
  recordPaymentAttempt,
  recordRefund,
  markRefundSucceeded,
} = await import("@/lib/services/orders");
const fulfillment = await import("@/lib/services/fulfillment");
const notifications = await import("@/lib/services/notifications");
const { processOutbox } = await import("@/lib/services/outbox");
const { applyResendEvent } = await import("@/lib/services/email-events");
const { submitContactMessage } = await import("@/lib/services/contact");
const { REVERSAL_REASON } = await import("@/lib/format/payment-state");
const { createProduct, placeOrder } = await import("./factories");

const system = { actorType: "SYSTEM" as const };

beforeEach(() => {
  h.sent.length = 0;
  h.failNext.length = 0;
  h.domains = [];
  h.domainError = null;
});

async function paidOrder(email = `buyer-${Date.now()}-${Math.random()}@example.com`) {
  const product = await createProduct({ basePrice: 4800, variants: [{ stock: 10 }] });
  const order = await placeOrder([{ variantId: product.variants[0]!.id, quantity: 2 }], { email });
  const providerReference = `cs_test_${order.id}`;
  await recordPaymentAttempt({ orderId: order.id, provider: "STRIPE", providerReference });
  await markOrderPaid({
    provider: "STRIPE",
    providerReference,
    providerPaymentId: `pi_${order.id}`,
    amount: order.total,
    currency: "USD",
  });
  return { order, email };
}

const sentTo = (to: string) => h.sent.filter((entry) => entry.payload.to === to);
const sentWithKey = (prefix: string) =>
  h.sent.filter((entry) => entry.idempotencyKey?.startsWith(prefix));

async function ship(orderId: string, trackingNumber = "1ZNOTIFY0001") {
  await fulfillment.markProcessing({ orderId, actor: system });
  await fulfillment.markPacked({ orderId, actor: system });
  const shipment = await fulfillment.createShipment({
    orderId,
    actor: system,
    carrierCode: "ups",
    trackingNumber,
  });
  await notifications.dispatchNotificationsNow({ orderId });
  await fulfillment.markShipped({ orderId, actor: system });
  await notifications.dispatchNotificationsNow({ orderId });
  return shipment;
}

describe("order confirmation and store notification", () => {
  it("sends both once per verified payment, never again on retries", async () => {
    const { order, email } = await paidOrder();
    // Nothing is sent inside the payment transaction itself.
    expect(h.sent).toHaveLength(0);

    await notifications.dispatchNotificationsNow({ orderId: order.id });
    const [confirmation] = sentTo(email);
    expect(confirmation?.payload).toMatchObject({
      from: "vv <orders@vv-mail.test>",
      subject: expect.stringMatching(/^Your VVRUE order VV-\d{6} is confirmed$/),
      replyTo: "support@example.com",
    });
    expect(confirmation?.idempotencyKey).toBe(`order-confirmation:${order.id}`);
    const html = String(confirmation?.payload.html);
    expect(html).toContain("Test Tee");
    expect(html).toContain("Size");
    expect(html).toContain("1 Test Street");
    expect(html).toMatch(/https:\/\/shop\.vv\.test\/orders\/[A-Za-z0-9_-]+/);
    expect(String(confirmation?.payload.text)).toMatch(/Total/);

    const [admin] = sentTo("owner@vv.test");
    expect(admin?.payload.subject).toMatch(/^New order VV-\d{6} · \$/);
    expect(String(admin?.payload.html)).toContain(`https://shop.vv.test/admin/orders/${order.id}`);
    expect(admin?.payload.replyTo).toBe(email);

    // Webhook retries, a second dispatch, the cron pass: no duplicates.
    await markOrderPaid({
      provider: "STRIPE",
      providerReference: `cs_test_${order.id}`,
      amount: order.total,
      currency: "USD",
    });
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    await notifications.processDueNotifications();
    expect(sentWithKey("order-confirmation:")).toHaveLength(1);
    expect(sentWithKey("admin-new-order:")).toHaveLength(1);
    expect(
      await prisma.emailEvent.findMany({
        where: { orderId: order.id },
        select: { template: true, status: true, attempts: true },
        orderBy: { template: "asc" },
      }),
    ).toEqual([
      { template: "admin-new-order", status: "SENT", attempts: 1 },
      { template: "order-confirmation", status: "SENT", attempts: 1 },
    ]);
  });

  it("retries a transient outage without failing the order or double-sending", async () => {
    const { order, email } = await paidOrder();
    h.failNext.push({
      name: "application_error",
      statusCode: 500,
      message: "Resend is having a moment",
    });
    const start = new Date();
    await notifications.dispatchNotificationsNow({ orderId: order.id });

    // The order stays paid; the event waits to retry; the store email still went out.
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentStatus: "PAID",
      status: "CONFIRMED",
    });
    const event = await prisma.outboxEvent.findFirstOrThrow({
      where: { orderId: order.id, type: "order.paid" },
    });
    expect(event).toMatchObject({ status: "PENDING", attempts: 1 });
    expect(event.lastError).toMatch(/Resend is having a moment/);
    expect(sentTo(email)).toHaveLength(0);
    expect(sentTo("owner@vv.test")).toHaveLength(1);

    await processOutbox({
      handlers: notifications.NOTIFICATION_HANDLERS,
      now: new Date(start.getTime() + 5 * 60_000),
    });
    expect(sentTo(email)).toHaveLength(1);
    expect(sentTo("owner@vv.test")).toHaveLength(1);
    expect(
      await prisma.emailEvent.findFirstOrThrow({
        where: { orderId: order.id, template: "order-confirmation" },
      }),
    ).toMatchObject({ status: "SENT", attempts: 2 });
  });

  it("fails permanent errors at once and lets the admin retry them", async () => {
    const { order, email } = await paidOrder();
    h.failNext.push({ name: "validation_error", statusCode: 422, message: "Invalid `to` field" });
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    const event = await prisma.outboxEvent.findFirstOrThrow({
      where: { orderId: order.id, type: "order.paid" },
    });
    expect(event).toMatchObject({ status: "FAILED", attempts: 1 });

    const retried = await notifications.retryNotification(event.id);
    expect(retried).toMatchObject({ ok: true, status: "PROCESSED" });
    expect(sentTo(email)).toHaveLength(1);
    expect(sentWithKey("admin-new-order:")).toHaveLength(1);
    expect(await notifications.retryNotification(event.id)).toMatchObject({
      ok: false,
      reason: "Already sent",
    });
  });
});

describe("shipping, delivery, and review emails", () => {
  it("emails tracking when shipped, again if it changes, then delivery and a delayed review invite", async () => {
    const { order, email } = await paidOrder();
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    h.sent.length = 0;

    await fulfillment.markProcessing({ orderId: order.id, actor: system });
    await fulfillment.markPacked({ orderId: order.id, actor: system });
    const shipment = await fulfillment.createShipment({
      orderId: order.id,
      actor: system,
      carrierCode: "ups",
      trackingNumber: "1ZSHIPMAIL01",
    });
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    // Label created, not handed over: no customer email yet.
    expect(sentTo(email)).toHaveLength(0);
    expect(
      await prisma.outboxEvent.findFirstOrThrow({
        where: { aggregateId: shipment.id, type: "shipment.created" },
      }),
    ).toMatchObject({
      status: "PROCESSED",
      result: expect.stringMatching(/emailed when the order is marked shipped/),
    });

    await fulfillment.markShipped({ orderId: order.id, actor: system });
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    const [shipping] = sentTo(email);
    expect(shipping?.payload.subject).toMatch(/is on its way$/);
    expect(String(shipping?.payload.html)).toContain("1ZSHIPMAIL01");
    expect(String(shipping?.payload.html)).toContain(
      'href="https://www.ups.com/track?tracknum=1ZSHIPMAIL01"',
    );
    expect(shipping?.idempotencyKey).toBe(`shipping-confirmation:${shipment.id}`);

    await fulfillment.updateShipmentTracking({
      shipmentId: shipment.id,
      actor: system,
      carrierCode: "ups",
      trackingNumber: "1ZSHIPMAIL02",
    });
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    expect(sentTo(email).at(-1)?.payload.subject).toMatch(/^Updated tracking for order/);

    await fulfillment.markDelivered({ orderId: order.id, actor: system });
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    expect(sentTo(email).at(-1)?.payload.subject).toMatch(/was delivered$/);
    expect(sentWithKey("review-invitation:")).toHaveLength(0);

    // The invitation goes out after the configured delay, once.
    const later = new Date(Date.now() + 8 * 24 * 60 * 60_000);
    await processOutbox({ handlers: notifications.NOTIFICATION_HANDLERS, now: later });
    await processOutbox({ handlers: notifications.NOTIFICATION_HANDLERS, now: later });
    const invites = sentWithKey("review-invitation:");
    expect(invites).toHaveLength(1);
    // One single-use, signed link per purchased product.
    expect(String(invites[0]?.payload.html)).toMatch(
      /https:\/\/shop\.vv\.test\/reviews\/write\?token=[a-z0-9]+\.[A-Za-z0-9_-]{43}/,
    );
    expect(await prisma.reviewInvitation.count({ where: { orderId: order.id } })).toBe(1);
    expect(sentWithKey("shipping-confirmation:")).toHaveLength(1);
  });

  it("doesn't invite a review for an order returned before the invite was due", async () => {
    const { order } = await paidOrder();
    await ship(order.id, "1ZRETURN01");
    await fulfillment.markDelivered({ orderId: order.id, actor: system });
    await fulfillment.markReturned({ orderId: order.id, actor: system, restock: false });
    await processOutbox({
      handlers: notifications.NOTIFICATION_HANDLERS,
      now: new Date(Date.now() + 8 * 24 * 60 * 60_000),
    });
    expect(sentWithKey("review-invitation:")).toHaveLength(0);
    expect(
      await prisma.outboxEvent.findFirstOrThrow({
        where: { orderId: order.id, type: "review.invitation" },
      }),
    ).toMatchObject({ status: "PROCESSED", result: expect.stringMatching(/returned/) });
  });
});

describe("payment failed, refunds, cancellations", () => {
  it("emails a failed payment only when it had been processing", async () => {
    const product = await createProduct({ basePrice: 3000, variants: [{ stock: 5 }] });
    const email = `processing-${Date.now()}@example.com`;
    const order = await placeOrder([{ variantId: product.variants[0]!.id, quantity: 1 }], {
      email,
    });
    await recordPaymentAttempt({
      orderId: order.id,
      provider: "PAYPAL",
      providerReference: `PP${order.id}`,
    });
    // An instant decline: the shopper sees it on the checkout, no email.
    await markPaymentFailed({
      provider: "PAYPAL",
      providerReference: `PP${order.id}`,
      reason: "Declined",
    });
    expect(
      await prisma.outboxEvent.count({ where: { orderId: order.id, type: "payment.failed" } }),
    ).toBe(0);

    // A payment under review that is later denied: email.
    await recordPaymentAttempt({
      orderId: order.id,
      provider: "PAYPAL",
      providerReference: `PP2${order.id}`,
    });
    await prisma.order.update({ where: { id: order.id }, data: { paymentStatus: "PENDING" } });
    await markPaymentFailed({
      provider: "PAYPAL",
      providerReference: `PP2${order.id}`,
      reason: "Denied",
    });
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    const [failed] = sentTo(email);
    expect(failed?.payload.subject).toMatch(/didn't go through$/);
    expect(String(failed?.payload.html)).toContain("PayPal");
  });

  it("confirms completed refunds but not reversals", async () => {
    const { order, email } = await paidOrder();
    const refund = await recordRefund({
      orderId: order.id,
      amount: 1000,
      reason: "Late delivery",
      providerRefundId: `re_${order.id}`,
      status: "PENDING",
      actor: system,
    });
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    expect(sentWithKey("refund:")).toHaveLength(0);
    await markRefundSucceeded(`re_${order.id}`);
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    expect(sentWithKey(`refund:${refund.id}`)).toHaveLength(1);
    expect(sentTo(email).at(-1)?.payload.subject).toMatch(/^Refund of \$10\.00 for order/);

    await recordRefund({
      orderId: order.id,
      amount: 500,
      reason: REVERSAL_REASON,
      providerRefundId: `rev_${order.id}`,
      status: "SUCCEEDED",
      actor: system,
    });
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    expect(sentWithKey("refund:")).toHaveLength(1);
  });
});

describe("contact form", () => {
  it("stores the message and notifies the store with reply-to the sender", async () => {
    const message = await submitContactMessage(
      {
        name: "Riley",
        email: "riley@example.com",
        topic: "Sizing & fit",
        orderNumber: "vv1042",
        message: "Does the heavyweight tee run large?",
      },
      { ipHash: "abc" },
    );
    expect(message.orderNumber).toBe("VV-001042");
    await notifications.dispatchNotificationsNow({ aggregateId: message.id });
    const [notice] = sentTo("owner@vv.test");
    expect(notice?.payload).toMatchObject({
      subject: "Contact form: Sizing & fit from Riley",
      replyTo: "riley@example.com",
    });
    expect(String(notice?.payload.text)).toContain("Does the heavyweight tee run large?");
  });
});

describe("delivery status and setup checks", () => {
  it("applies Resend delivery events without hiding bounces", async () => {
    const { order } = await paidOrder();
    await notifications.dispatchNotificationsNow({ orderId: order.id });
    const sent = await prisma.emailEvent.findFirstOrThrow({
      where: { orderId: order.id, template: "order-confirmation" },
    });
    const id = sent.providerMessageId!;
    expect(
      await applyResendEvent({
        type: "email.bounced",
        data: { email_id: id, bounce: { message: "Mailbox full" } },
      }),
    ).toBe("PROCESSED");
    expect(await applyResendEvent({ type: "email.delivered", data: { email_id: id } })).toBe(
      "IGNORED",
    );
    expect(await prisma.emailEvent.findUniqueOrThrow({ where: { id: sent.id } })).toMatchObject({
      status: "BOUNCED",
      error: "Bounced: Mailbox full",
    });
    expect(await applyResendEvent({ type: "email.opened", data: { email_id: id } })).toBe(
      "IGNORED",
    );
  });

  it("reports whether the sender domain is verified", async () => {
    h.domains = [{ name: "vv-mail.test", status: "verified", region: "us-east-1" }];
    expect((await notifications.getEmailHealth()).domain).toMatchObject({ state: "verified" });
    h.domains = [{ name: "vv-mail.test", status: "pending", region: "us-east-1" }];
    expect((await notifications.getEmailHealth()).domain).toMatchObject({ state: "pending" });
    h.domains = [];
    expect((await notifications.getEmailHealth()).domain).toMatchObject({ state: "not_found" });
    h.domainError = { name: "restricted_api_key", message: "restricted" };
    expect((await notifications.getEmailHealth()).domain).toMatchObject({
      state: "unknown",
      detail: expect.stringMatching(/can only send/),
    });
  });
});
