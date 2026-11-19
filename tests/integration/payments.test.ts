import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as PayPalModule from "@/lib/payments/paypal";
import type * as NextServerModule from "next/server";

/**
 * Stripe and PayPal flows against the real database. The providers are
 * replaced by in-memory fakes (no network); webhook signatures use Stripe's
 * real signing code so verification is exercised for real.
 */
const WEBHOOK_SECRET = "whsec_integration_0123456789abcdef";

type FakeSession = {
  id: string;
  object: "checkout.session";
  client_secret: string;
  status: "open" | "complete" | "expired";
  payment_status: "unpaid" | "paid";
  amount_total: number;
  currency: string;
  customer_email: string | null;
  client_reference_id: string | null;
  metadata: Record<string, string>;
  payment_intent: string | null;
  payment_method_types: string[];
};

type LineItem = {
  quantity: number;
  price_data: { unit_amount: number; product_data: { name: string } };
};

const h = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  stripeConfigured: true,
  sessions: new Map<string, FakeSession>(),
  coupons: new Map<string, number>(),
  lineItems: new Map<string, LineItem[]>(),
  idempotencyKeys: [] as string[],
  refundStatus: "succeeded" as "succeeded" | "pending" | "failed",
  paypalOrders: new Map<
    string,
    {
      status: string;
      body: {
        purchase_units: Array<{
          custom_id?: string;
          amount: { currency_code: string; value: string; breakdown?: unknown };
        }>;
      };
      captures: Array<Record<string, unknown>>;
    }
  >(),
  captureCalls: 0,
  captureStatus: "COMPLETED" as "COMPLETED" | "PENDING" | "DECLINED",
  captureError: null as string | null,
  paypalVerified: true,
  seq: 0,
}));

const next = (prefix: string) => `${prefix}_${++h.seq}`;

/** The buyer approves the PayPal order in PayPal's window (simulated). */
const approve = (paypalOrderId: string) => {
  h.paypalOrders.get(paypalOrderId)!.status = "APPROVED";
};

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookies.has(name) ? { name, value: h.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void h.cookies.set(name, value),
    delete: (name: string) => void h.cookies.delete(name),
  }),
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

vi.mock("@/lib/payments/stripe", async () => {
  const { default: Stripe } = await import("stripe");
  const real = new Stripe("sk_test_signing_only");
  const fake = {
    coupons: {
      create: async (params: { amount_off: number }, options: { idempotencyKey: string }) => {
        h.idempotencyKeys.push(options.idempotencyKey);
        const id = next("co");
        h.coupons.set(id, params.amount_off);
        return { id, amount_off: params.amount_off };
      },
    },
    checkout: {
      sessions: {
        create: async (
          params: {
            line_items: LineItem[];
            discounts?: Array<{ coupon: string }>;
            customer_email: string;
            client_reference_id: string;
            metadata: Record<string, string>;
            ui_mode: string;
          },
          options: { idempotencyKey: string },
        ) => {
          h.idempotencyKeys.push(options.idempotencyKey);
          const subtotal = params.line_items.reduce(
            (sum, line) => sum + line.price_data.unit_amount * line.quantity,
            0,
          );
          const discount = (params.discounts ?? []).reduce(
            (sum, entry) => sum + (h.coupons.get(entry.coupon) ?? 0),
            0,
          );
          const id = next("cs_test");
          const session: FakeSession = {
            id,
            object: "checkout.session",
            client_secret: `${id}_secret`,
            status: "open",
            payment_status: "unpaid",
            amount_total: subtotal - discount,
            currency: "usd",
            customer_email: params.customer_email,
            client_reference_id: params.client_reference_id,
            metadata: params.metadata,
            payment_intent: null,
            payment_method_types: ["card"],
          };
          h.sessions.set(id, session);
          h.lineItems.set(id, params.line_items);
          return { ...session, ui_mode: params.ui_mode };
        },
        retrieve: async (id: string) => {
          const session = h.sessions.get(id);
          if (!session) throw new Error(`No such session ${id}`);
          return { ...session };
        },
        expire: async (id: string) => {
          const session = h.sessions.get(id);
          if (!session || session.status !== "open") throw new Error("Session not open");
          session.status = "expired";
          return { ...session };
        },
      },
    },
    refunds: {
      create: async (
        params: { payment_intent: string; amount: number; metadata: Record<string, string> },
        options: { idempotencyKey: string },
      ) => {
        h.idempotencyKeys.push(options.idempotencyKey);
        return {
          id: next("re"),
          status: h.refundStatus,
          amount: params.amount,
          payment_intent: params.payment_intent,
          metadata: params.metadata,
        };
      },
    },
  };
  return {
    isStripeConfigured: () => h.stripeConfigured,
    stripePublishableKey: () => "pk_test_fake",
    getStripe: () => fake,
    constructStripeEvent: (body: string, signature: string) =>
      real.webhooks.constructEvent(body, signature, WEBHOOK_SECRET),
    resetStripeClient: () => {},
  };
});

vi.mock("@/lib/payments/paypal", async (importOriginal) => {
  const actual = await importOriginal<typeof PayPalModule>();
  const fake = {
    createOrder: async (
      body: {
        purchase_units: Array<{
          custom_id?: string;
          amount: { currency_code: string; value: string };
        }>;
      },
      requestId: string,
    ) => {
      h.idempotencyKeys.push(requestId);
      const id = next("PAYPALORDER").replace("_", "").toUpperCase();
      h.paypalOrders.set(id, { status: "CREATED", body, captures: [] });
      return {
        id,
        status: "CREATED",
        purchase_units: [{ amount: body.purchase_units[0]?.amount }],
      };
    },
    getOrder: async (id: string) => {
      const order = h.paypalOrders.get(id);
      if (!order) throw new actual.PayPalError("Not found", 404, ["RESOURCE_NOT_FOUND"]);
      const unit = order.body.purchase_units[0]!;
      return {
        id,
        status: order.status,
        purchase_units: [
          {
            custom_id: unit.custom_id,
            amount: unit.amount,
            ...(order.captures.length ? { payments: { captures: order.captures } } : {}),
          },
        ],
      };
    },
    captureOrder: async (id: string, requestId: string) => {
      h.idempotencyKeys.push(requestId);
      h.captureCalls += 1;
      if (h.captureError) throw new actual.PayPalError("Declined", 422, [h.captureError]);
      const order = h.paypalOrders.get(id);
      if (!order) throw new actual.PayPalError("Not found", 404, ["RESOURCE_NOT_FOUND"]);
      if (order.status === "COMPLETED") {
        throw new actual.PayPalError("Already captured", 422, ["ORDER_ALREADY_CAPTURED"]);
      }
      if (order.status !== "APPROVED") {
        throw new actual.PayPalError("Not approved", 422, ["ORDER_NOT_APPROVED"]);
      }
      order.status = "COMPLETED";
      const amount = order.body.purchase_units[0]!.amount;
      order.captures = [
        {
          id: next("CAPTURE").toUpperCase(),
          status: h.captureStatus,
          amount: { currency_code: amount.currency_code, value: amount.value },
          supplementary_data: { related_ids: { order_id: id } },
        },
      ];
      return {
        id,
        status: "COMPLETED",
        purchase_units: [{ payments: { captures: order.captures } }],
      };
    },
    refundCapture: async (
      captureId: string,
      body: { amount: { currency_code: string; value: string } },
      requestId: string,
    ) => {
      h.idempotencyKeys.push(requestId);
      return { id: next("PPREFUND"), status: "COMPLETED", amount: body.amount };
    },
    verifyWebhook: async () => h.paypalVerified,
  };
  return {
    ...actual,
    isPayPalConfigured: () => true,
    paypalClientId: () => "paypal-client",
    paypal: fake,
  };
});

const { default: Stripe } = await import("stripe");
const { prisma } = await import("@/lib/db/prisma");
const payments = await import("@/lib/services/payments");
const { dispatchNotificationsNow } = await import("@/lib/services/notifications");
const checkoutActions = await import("@/lib/actions/checkout");
const stripeRoute = await import("@/app/api/webhooks/stripe/route");
const paypalRoute = await import("@/app/api/webhooks/paypal/route");
const createOrderRoute = await import("@/app/api/payments/paypal/create-order/route");
const captureOrderRoute = await import("@/app/api/payments/paypal/capture-order/route");
const { REVERSAL_REASON, paymentState } = await import("@/lib/format/payment-state");
const { setSetting } = await import("@/lib/services/settings");
const { cancelOrder } = await import("@/lib/services/orders");
const { createProduct, placeOrder } = await import("./factories");

const signer = new Stripe("sk_test_signing_only");

function stripeWebhook(event: Record<string, unknown>, secret = WEBHOOK_SECRET) {
  const payload = JSON.stringify({ object: "event", ...event });
  const signature = signer.webhooks.generateTestHeaderString({ payload, secret });
  return stripeRoute.POST(
    new Request("http://localhost/api/webhooks/stripe", {
      method: "POST",
      body: payload,
      headers: { "stripe-signature": signature, "content-type": "application/json" },
    }),
  );
}

function payInFake(sessionId: string) {
  const session = h.sessions.get(sessionId)!;
  Object.assign(session, {
    status: "complete",
    payment_status: "paid",
    payment_intent: next("pi"),
  });
  return { ...session };
}

async function pendingOrder(
  options: { stock?: number; discountCode?: string; email?: string } = {},
) {
  const product = await createProduct({
    basePrice: 4000,
    variants: [{ stock: options.stock ?? 5 }],
  });
  const variantId = product.variants[0]!.id;
  const order = await placeOrder([{ variantId, quantity: 2 }], {
    email: options.email,
    discountCode: options.discountCode,
  });
  const row = await prisma.order.findUniqueOrThrow({
    where: { id: order.id },
    include: { cart: { select: { token: true } } },
  });
  return { order: row, variantId };
}

beforeEach(() => {
  h.cookies.clear();
  h.stripeConfigured = true;
  h.sessions.clear();
  h.coupons.clear();
  h.lineItems.clear();
  h.idempotencyKeys.length = 0;
  h.refundStatus = "succeeded";
  h.paypalOrders.clear();
  h.captureStatus = "COMPLETED";
  h.captureError = null;
  h.captureCalls = 0;
  h.paypalVerified = true;
});

describe("Stripe Checkout Sessions", () => {
  it("opens a session that mirrors the order total and reuses it while open", async () => {
    await prisma.discount.create({
      data: { code: "TENOFF", type: "FIXED_AMOUNT", value: 1000, currency: "USD" },
    });
    const { order } = await pendingOrder({ discountCode: "TENOFF" });
    expect(order.discountTotal).toBe(1000);

    const first = await payments.startStripePayment(order.id);
    const session = h.sessions.get(first.sessionId)!;
    expect(session.amount_total).toBe(order.total);
    expect(
      h.lineItems.get(first.sessionId)!.map((line) => line.price_data.product_data.name),
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Test Tee/),
        expect.stringMatching(/^Shipping/),
      ]),
    );
    expect(h.idempotencyKeys).toEqual([
      `vv-coupon:${order.id}:1`,
      `vv-checkout-session:${order.id}:1`,
    ]);

    const again = await payments.startStripePayment(order.id);
    expect(again).toEqual(first);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentProvider: "STRIPE",
    });
  });

  it("confirms once from the webhook, sells the held stock, and emails the receipt once", async () => {
    const { order, variantId } = await pendingOrder({ stock: 5 });
    const { sessionId } = await payments.startStripePayment(order.id);
    const paid = payInFake(sessionId);

    const event = { id: "evt_1", type: "checkout.session.completed", data: { object: paid } };
    const response = await stripeWebhook(event);
    expect(response.status).toBe(200);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: "CONFIRMED",
      paymentStatus: "PAID",
    });
    expect(
      await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } }),
    ).toMatchObject({
      stock: 3,
      reservedStock: 0,
    });
    const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } });
    expect(payment).toMatchObject({
      status: "SUCCEEDED",
      providerPaymentId: paid.payment_intent,
      amount: order.total,
    });

    // Redelivery and the return page are both no-ops.
    expect(await (await stripeWebhook(event)).json()).toMatchObject({ duplicate: true });
    expect(await payments.syncStripeSession(sessionId)).toMatchObject({ state: "paid" });
    expect(
      await prisma.inventoryAdjustment.count({ where: { orderId: order.id, reason: "SALE" } }),
    ).toBe(1);
    // Email isn't configured in tests: one attempt is recorded, never a second.
    expect(
      await prisma.emailEvent.findMany({
        where: { orderId: order.id },
        select: { template: true },
      }),
    ).toEqual([{ template: "order-confirmation" }]);
  });

  it("rejects bad signatures and retries a failed event later", async () => {
    const { order } = await pendingOrder();
    const { sessionId } = await payments.startStripePayment(order.id);
    expect(
      (
        await stripeWebhook(
          {
            id: "evt_bad",
            type: "checkout.session.completed",
            data: { object: payInFake(sessionId) },
          },
          "whsec_wrong_secret_000000000000",
        )
      ).status,
    ).toBe(400);

    // An event for a session we can't place fails (500) and is retried on redelivery.
    const orphan = {
      ...h.sessions.get(sessionId)!,
      id: "cs_test_unknown",
      metadata: {},
      client_reference_id: null,
    };
    const failed = await stripeWebhook({
      id: "evt_orphan",
      type: "checkout.session.completed",
      data: { object: orphan },
    });
    expect(failed.status).toBe(500);
    expect(
      await prisma.webhookEvent.findFirstOrThrow({ where: { eventId: "evt_orphan" } }),
    ).toMatchObject({ status: "FAILED" });
    expect(
      (await stripeWebhook({ id: "evt_ignored", type: "customer.created", data: { object: {} } }))
        .status,
    ).toBe(200);
    expect(
      await prisma.webhookEvent.findFirstOrThrow({ where: { eventId: "evt_ignored" } }),
    ).toMatchObject({ status: "IGNORED" });
  });

  it("records declines, refuses expired checkouts, and closes sessions of ended orders", async () => {
    const { order } = await pendingOrder();
    const { sessionId } = await payments.startStripePayment(order.id);
    await stripeWebhook({
      id: "evt_declined",
      type: "payment_intent.payment_failed",
      data: {
        object: {
          id: "pi_x",
          object: "payment_intent",
          metadata: { orderId: order.id },
          last_payment_error: { message: "Your card was declined." },
        },
      },
    });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentStatus: "FAILED",
      status: "PENDING",
    });
    // The shopper can try again on the same session.
    expect((await payments.startStripePayment(order.id)).sessionId).toBe(sessionId);

    await cancelOrder({ orderId: order.id, reason: "test", actor: { actorType: "SYSTEM" } });
    expect(await payments.closeStalePaymentSessions()).toBe(1);
    expect(h.sessions.get(sessionId)!.status).toBe("expired");
    expect(await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } })).toMatchObject({
      status: "CANCELLED",
    });

    const late = await pendingOrder();
    await prisma.order.update({
      where: { id: late.order.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(payments.startStripePayment(late.order.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("refunds through Stripe idempotently and records dashboard refunds", async () => {
    const { order } = await pendingOrder();
    const { sessionId } = await payments.startStripePayment(order.id);
    await payments.applyStripeSession({ ...payInFake(sessionId) } as never, {
      actorType: "WEBHOOK",
    });

    const refund = await payments.refundOrderPayment({
      orderId: order.id,
      amount: 1500,
      reason: "Damaged",
      adminUserId: null,
    });
    expect(refund).toMatchObject({ status: "SUCCEEDED", amount: 1500 });
    expect(h.idempotencyKeys).toContain(`vv-refund:${refund.id}`);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentStatus: "PARTIALLY_REFUNDED",
      amountRefunded: 1500,
    });
    // The provider's webhook for our own refund doesn't double count.
    const intent = (await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } }))
      .providerPaymentId!;
    await stripeWebhook({
      id: "evt_refund_ours",
      type: "refund.updated",
      data: {
        object: {
          id: refund.providerRefundId,
          object: "refund",
          status: "succeeded",
          amount: 1500,
          payment_intent: intent,
          metadata: { refundId: refund.id },
        },
      },
    });
    // A refund made in the Stripe Dashboard is recorded from its webhook.
    await stripeWebhook({
      id: "evt_refund_dash",
      type: "refund.created",
      data: {
        object: {
          id: "re_dashboard",
          object: "refund",
          status: "succeeded",
          amount: 500,
          payment_intent: intent,
          metadata: {},
        },
      },
    });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      amountRefunded: 2000,
    });
    await expect(
      payments.refundOrderPayment({ orderId: order.id, amount: order.total, adminUserId: null }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(
      await prisma.emailEvent.count({ where: { orderId: order.id, template: "refund" } }),
    ).toBe(2);
  });
});

describe("PayPal Orders API", () => {
  it("creates an order with a matching breakdown and captures it on the server", async () => {
    await prisma.discount.create({ data: { code: "PP10", type: "PERCENTAGE", value: 10 } });
    const { order, variantId } = await pendingOrder({ discountCode: "PP10" });
    const { paypalOrderId } = await payments.startPayPalPayment(order.id);
    const sent = h.paypalOrders.get(paypalOrderId)!.body.purchase_units[0]!.amount;
    expect(sent.value).toBe((order.total / 100).toFixed(2));
    expect(sent.breakdown).toMatchObject({
      discount: { value: (order.discountTotal / 100).toFixed(2) },
    });

    // A PayPal order from someone else's checkout can't be attached.
    const other = await pendingOrder();
    await expect(
      payments.capturePayPalPayment(other.order.id, paypalOrderId),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Not approved in PayPal yet: nothing is captured.
    await expect(payments.capturePayPalPayment(order.id, paypalOrderId)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(h.captureCalls).toBe(0);

    approve(paypalOrderId);
    const outcome = await payments.capturePayPalPayment(order.id, paypalOrderId);
    expect(outcome).toMatchObject({ state: "paid" });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentStatus: "PAID",
      paymentProvider: "PAYPAL",
    });
    expect(
      await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } }),
    ).toMatchObject({ reservedStock: 0 });
    expect(h.idempotencyKeys).toContain(`vv-paypal-capture:${paypalOrderId}`);
  });

  it("asks for another funding source on a decline and holds stock while a capture is pending", async () => {
    const { order } = await pendingOrder();
    const { paypalOrderId } = await payments.startPayPalPayment(order.id);
    approve(paypalOrderId);
    h.captureError = "INSTRUMENT_DECLINED";
    expect(await payments.capturePayPalPayment(order.id, paypalOrderId)).toEqual({
      state: "retry",
    });

    h.captureError = null;
    h.captureStatus = "PENDING";
    expect(await payments.capturePayPalPayment(order.id, paypalOrderId)).toMatchObject({
      state: "processing",
    });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentStatus: "PENDING",
      expiresAt: null,
    });

    // PayPal later denies it: the shopper gets a short window to pay another way.
    const denied = await paypalRoute.POST(
      new Request("http://localhost/api/webhooks/paypal", {
        method: "POST",
        body: JSON.stringify({
          id: "WH-1",
          event_type: "PAYMENT.CAPTURE.DENIED",
          resource: {
            id: "CAP-X",
            status: "DECLINED",
            amount: { currency_code: "USD", value: "1.00" },
            supplementary_data: { related_ids: { order_id: paypalOrderId } },
          },
        }),
      }),
    );
    expect(denied.status).toBe(200);
    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.paymentStatus).toBe("FAILED");
    expect(after.expiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("refuses webhooks PayPal doesn't verify", async () => {
    h.paypalVerified = false;
    const response = await paypalRoute.POST(
      new Request("http://localhost/api/webhooks/paypal", {
        method: "POST",
        body: JSON.stringify({ id: "WH-2", event_type: "PAYMENT.CAPTURE.COMPLETED", resource: {} }),
      }),
    );
    expect(response.status).toBe(400);
    expect(await prisma.webhookEvent.count()).toBe(0);
  });
});

function paypalWebhook(event: Record<string, unknown>) {
  return paypalRoute.POST(
    new Request("http://localhost/api/webhooks/paypal", {
      method: "POST",
      body: JSON.stringify(event),
    }),
  );
}

function storefrontPost(
  route: { POST: (request: Request) => Promise<Response> },
  body: unknown,
  origin = "http://localhost:3000",
) {
  return route.POST(
    new Request("http://localhost:3000/api/payments/paypal/x", {
      method: "POST",
      headers: { "content-type": "application/json", origin, host: "localhost:3000" },
      body: JSON.stringify(body),
    }),
  );
}

/** A PayPal-paid order, captured through the storefront route. */
async function paidWithPayPal() {
  const { order, variantId } = await pendingOrder({ stock: 5 });
  h.cookies.set("vv_cart", order.cart!.token);
  const created = await storefrontPost(createOrderRoute, { orderToken: order.publicToken });
  const { orderId: paypalOrderId } = (await created.json()) as { orderId: string };
  approve(paypalOrderId);
  const captured = await storefrontPost(captureOrderRoute, {
    orderToken: order.publicToken,
    orderId: paypalOrderId,
  });
  expect(captured.status).toBe(200);
  const payment = await prisma.payment.findFirstOrThrow({
    where: { orderId: order.id, provider: "PAYPAL" },
  });
  return { order, variantId, paypalOrderId, payment };
}

describe("PayPal storefront routes", () => {
  it("creates and captures only for the bag that started the checkout, from this site", async () => {
    const { order, variantId } = await pendingOrder({ stock: 5 });

    // No bag cookie: the order isn't yours.
    expect((await storefrontPost(createOrderRoute, { orderToken: order.publicToken })).status).toBe(
      404,
    );
    h.cookies.set("vv_cart", order.cart!.token);
    // Cross-site POSTs are refused before anything else.
    expect(
      (
        await storefrontPost(
          createOrderRoute,
          { orderToken: order.publicToken },
          "https://evil.example",
        )
      ).status,
    ).toBe(403);
    // Client-sent prices are ignored: the body only names the order.
    const created = await storefrontPost(createOrderRoute, {
      orderToken: order.publicToken,
      amount: "0.01",
      total: 1,
    });
    expect(created.status).toBe(200);
    const { orderId: paypalOrderId } = (await created.json()) as { orderId: string };
    expect(h.paypalOrders.get(paypalOrderId)!.body.purchase_units[0]).toMatchObject({
      custom_id: order.id,
      amount: { currency_code: "USD", value: (order.total / 100).toFixed(2) },
    });

    // onApprove fired but PayPal says the buyer hasn't approved: not paid.
    const early = await storefrontPost(captureOrderRoute, {
      orderToken: order.publicToken,
      orderId: paypalOrderId,
    });
    expect(early.status).toBe(409);
    expect(h.captureCalls).toBe(0);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus).toBe(
      "UNPAID",
    );

    approve(paypalOrderId);
    const captured = await storefrontPost(captureOrderRoute, {
      orderToken: order.publicToken,
      orderId: paypalOrderId,
    });
    expect(await captured.json()).toEqual({
      status: "COMPLETED",
      redirectTo: `/orders/${order.publicToken}`,
    });

    // A duplicate onApprove (double click, retried request) resolves to the same payment.
    const again = await storefrontPost(captureOrderRoute, {
      orderToken: order.publicToken,
      orderId: paypalOrderId,
    });
    expect(again.status).toBe(200);
    expect(h.captureCalls).toBe(1);
    expect(await prisma.payment.count({ where: { orderId: order.id, status: "SUCCEEDED" } })).toBe(
      1,
    );
    expect(
      await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } }),
    ).toMatchObject({ stock: 3, reservedStock: 0 });
    expect(
      await prisma.inventoryAdjustment.count({ where: { orderId: order.id, reason: "SALE" } }),
    ).toBe(1);
    expect(
      await prisma.emailEvent.count({
        where: { orderId: order.id, template: "order-confirmation" },
      }),
    ).toBe(1);
  });

  it("refuses to capture when PayPal's amount or currency differs from the order", async () => {
    for (const tamper of [
      (amount: { currency_code: string; value: string }) => (amount.currency_code = "EUR"),
      (amount: { currency_code: string; value: string }) => (amount.value = "1.00"),
    ]) {
      const { order, variantId } = await pendingOrder();
      h.cookies.set("vv_cart", order.cart!.token);
      const { paypalOrderId } = await payments.startPayPalPayment(order.id);
      approve(paypalOrderId);
      tamper(h.paypalOrders.get(paypalOrderId)!.body.purchase_units[0]!.amount);

      const response = await storefrontPost(captureOrderRoute, {
        orderToken: order.publicToken,
        orderId: paypalOrderId,
      });
      expect(response.status).toBe(409);
      expect(((await response.json()) as { error: string }).error).toMatch(/doesn't match/);
      expect(h.captureCalls).toBe(0);
      expect(
        await prisma.payment.findFirstOrThrow({ where: { providerReference: paypalOrderId } }),
      ).toMatchObject({ status: "FAILED" });
      const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(after.paymentStatus).not.toBe("PAID");
      // The hold stays until the shopper pays another way or it expires.
      expect(
        (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).reservedStock,
      ).toBe(2);
    }
  });

  it("captures on the redirect return only for the matching order", async () => {
    const { order } = await pendingOrder();
    const other = await pendingOrder();
    const { paypalOrderId } = await payments.startPayPalPayment(order.id);
    approve(paypalOrderId);

    expect(await payments.capturePayPalReturn(other.order.publicToken, paypalOrderId)).toBeNull();
    expect(await payments.capturePayPalReturn(order.publicToken, paypalOrderId)).toMatchObject({
      state: "paid",
    });
    // Reloading the return page doesn't capture again.
    expect(await payments.capturePayPalReturn(order.publicToken, paypalOrderId)).toBeNull();
    expect(h.captureCalls).toBe(1);
  });

  it("releases the hold when the checkout is cancelled and won't capture it later", async () => {
    const { order, variantId } = await pendingOrder();
    const { paypalOrderId } = await payments.startPayPalPayment(order.id);
    await cancelOrder({
      orderId: order.id,
      reason: "Cancelled by customer",
      actor: { actorType: "CUSTOMER" },
    });
    expect(
      (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).reservedStock,
    ).toBe(0);
    approve(paypalOrderId);
    await expect(payments.capturePayPalPayment(order.id, paypalOrderId)).rejects.toBeTruthy();
    expect(h.captureCalls).toBe(0);
  });
});

describe("PayPal webhooks and refunds", () => {
  it("processes capture webhooks once, even when PayPal retries them", async () => {
    const { order } = await pendingOrder({ stock: 5 });
    const { paypalOrderId } = await payments.startPayPalPayment(order.id);
    const event = {
      id: "WH-CAPTURE-1",
      event_type: "PAYMENT.CAPTURE.COMPLETED",
      resource: {
        id: "CAPTURE-WEBHOOK-1",
        status: "COMPLETED",
        amount: { currency_code: "USD", value: (order.total / 100).toFixed(2) },
        supplementary_data: { related_ids: { order_id: paypalOrderId } },
      },
    };
    expect((await paypalWebhook(event)).status).toBe(200);
    const retry = await paypalWebhook(event);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ duplicate: true });
    // The same capture under a new event id (PayPal resends) is still one sale.
    expect((await paypalWebhook({ ...event, id: "WH-CAPTURE-2" })).status).toBe(200);

    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentStatus: "PAID",
      status: "CONFIRMED",
    });
    expect(
      await prisma.inventoryAdjustment.count({ where: { orderId: order.id, reason: "SALE" } }),
    ).toBe(1);
    expect(
      await prisma.emailEvent.count({
        where: { orderId: order.id, template: "order-confirmation" },
      }),
    ).toBe(1);
  });

  it("marks voided PayPal orders cancelled", async () => {
    const { order } = await pendingOrder();
    const { paypalOrderId } = await payments.startPayPalPayment(order.id);
    await paypalWebhook({
      id: "WH-VOID",
      event_type: "CHECKOUT.ORDER.VOIDED",
      resource: { id: paypalOrderId, status: "VOIDED" },
    });
    expect(
      await prisma.payment.findFirstOrThrow({ where: { providerReference: paypalOrderId } }),
    ).toMatchObject({ status: "CANCELLED" });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus).toBe(
      "UNPAID",
    );
  });

  it("refunds PayPal captures in part and in full, and records reversals for review", async () => {
    const { order, payment } = await paidWithPayPal();
    const partial = await payments.refundOrderPayment({
      orderId: order.id,
      amount: 1000,
      reason: "Late delivery",
      adminUserId: null,
    });
    expect(partial).toMatchObject({ status: "SUCCEEDED", amount: 1000 });
    expect(h.idempotencyKeys).toContain(`vv-refund:${partial.id}`);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentStatus: "PARTIALLY_REFUNDED",
      amountRefunded: 1000,
    });
    await expect(
      payments.refundOrderPayment({ orderId: order.id, amount: order.total, adminUserId: null }),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    // A chargeback reverses 500 more: recorded, flagged, and no "refund" email for it.
    const reversal = {
      id: "WH-REVERSED",
      event_type: "PAYMENT.CAPTURE.REVERSED",
      resource: {
        id: "PP-REVERSAL-1",
        status: "COMPLETED",
        amount: { currency_code: "USD", value: "5.00" },
        links: [
          {
            rel: "up",
            href: `https://api-m.sandbox.paypal.com/v2/payments/captures/${payment.providerPaymentId}`,
          },
        ],
      },
    };
    expect((await paypalWebhook(reversal)).status).toBe(200);
    expect((await paypalWebhook(reversal)).status).toBe(200);
    const flagged = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(flagged).toMatchObject({ requiresAttention: true, amountRefunded: 1500 });
    expect(flagged.attentionReason).toMatch(/reversed 5\.00 USD/);
    const refunds = await prisma.refund.findMany({ where: { orderId: order.id } });
    expect(refunds.filter((refund) => refund.reason === REVERSAL_REASON)).toHaveLength(1);
    const attempt = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
      include: { refunds: true },
    });
    expect(paymentState(attempt)).toBe("reversed");

    // Refund the rest: fully refunded, one refund email per shop refund.
    const rest = order.total - 1500;
    await payments.refundOrderPayment({ orderId: order.id, amount: rest, adminUserId: null });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      paymentStatus: "REFUNDED",
      amountRefunded: order.total,
    });
    // Refund emails go out through the outbox (the admin action delivers them right away).
    await dispatchNotificationsNow({ orderId: order.id });
    expect(
      await prisma.emailEvent.count({ where: { orderId: order.id, template: "refund" } }),
    ).toBe(2);
  });
});

describe("checkout actions", () => {
  it("only the bag that started a checkout can pay for it", async () => {
    const { order } = await pendingOrder();
    expect(await checkoutActions.startStripePaymentAction(order.publicToken)).toMatchObject({
      ok: false,
    });
    h.cookies.set("vv_cart", order.cart!.token);
    const result = await checkoutActions.startStripePaymentAction(order.publicToken);
    expect(result).toMatchObject({
      ok: true,
      returnUrl: expect.stringContaining(`/orders/${order.publicToken}?session_id=cs_test_`),
    });
  });

  it("offers only providers that are enabled and configured", async () => {
    await setSetting("payments", { providers: ["STRIPE", "PAYPAL"] });
    expect(await payments.availableProviders()).toEqual(["STRIPE", "PAYPAL"]);
    h.stripeConfigured = false;
    expect(await payments.availableProviders()).toEqual(["PAYPAL"]);
    await setSetting("payments", { providers: ["STRIPE"] });
    expect(await payments.availableProviders()).toEqual([]);
    const { order } = await pendingOrder();
    await expect(payments.startStripePayment(order.id)).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
  });
});
