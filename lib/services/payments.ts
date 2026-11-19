import "server-only";

import type Stripe from "stripe";

import { logger } from "@/lib/observability/logger";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import type {
  Order,
  OrderAddress,
  OrderItem,
  PaymentProvider,
} from "@/lib/generated/prisma/client";
import { formatOrderNumber } from "@/lib/format/order-status";
import { REVERSAL_REASON } from "@/lib/format/payment-state";
import { fromProviderDecimal, toProviderDecimal } from "@/lib/payments/amounts";
import { isPayPalConfigured, paypal, PayPalError, type PayPalCapture } from "@/lib/payments/paypal";
import { getStripe, isStripeConfigured } from "@/lib/payments/stripe";
import { DomainError } from "@/lib/services/errors";
import {
  markOrderPaid,
  markPaymentFailed,
  markRefundFailed,
  markRefundSucceeded,
  recordPaymentAttempt,
  recordRefund,
} from "@/lib/services/orders";
import { getSetting } from "@/lib/services/settings";

/**
 * Payment providers for the custom checkout.
 *
 * - Amounts always come from the order the server priced; the browser never
 *   sends one. Provider totals are checked against the order before use.
 * - Every provider call carries an idempotency key, and confirmation goes
 *   through `markOrderPaid`, which is safe to repeat (webhook retries, the
 *   return page, and the client callback can all report the same payment).
 * - Webhooks are the source of truth; synchronous confirmations (return page,
 *   PayPal capture) only speed things up and are verified server-to-server.
 */

type PayableOrder = Order & { items: OrderItem[]; addresses: OrderAddress[] };

export type PaymentOutcome =
  | { state: "paid"; orderId: string; publicToken: string }
  | { state: "processing"; orderId: string; publicToken: string }
  | {
      state: "open" | "expired" | "failed";
      orderId: string;
      publicToken: string;
      message?: string;
    };

/** Stripe needs at least 30 minutes before a Checkout Session can expire. */
const STRIPE_MIN_SESSION_MS = 31 * 60_000;
const OPEN_ATTEMPTS = ["PENDING", "REQUIRES_ACTION", "FAILED"] as const;

function siteUrl(path: string) {
  return new URL(path, env.NEXT_PUBLIC_SITE_URL).toString();
}

/** An order that can still be paid: pending, unpaid (or a failed try), hold not expired. */
async function loadPayableOrder(orderId: string, now = new Date()): Promise<PayableOrder> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { orderBy: { createdAt: "asc" } }, addresses: true },
  });
  if (!order) throw new DomainError("NOT_FOUND", "Order not found");
  if (order.paymentStatus === "PAID" || order.status === "CONFIRMED") {
    throw new DomainError("INVALID_TRANSITION", "This order is already paid.");
  }
  if (order.status !== "PENDING" || !["UNPAID", "FAILED"].includes(order.paymentStatus)) {
    throw new DomainError("INVALID_TRANSITION", "This order can no longer be paid.");
  }
  if (order.expiresAt && order.expiresAt <= now) {
    throw new DomainError(
      "CONFLICT",
      "Your checkout expired and the items were released. Your bag is still saved.",
    );
  }
  return order;
}

async function setOrderProvider(orderId: string, provider: PaymentProvider) {
  await prisma.order.update({ where: { id: orderId }, data: { paymentProvider: provider } });
}

async function setPaymentStatus(
  providerReference: string,
  provider: PaymentProvider,
  status: "EXPIRED" | "CANCELLED",
) {
  await prisma.payment.updateMany({
    where: { provider, providerReference, status: { in: [...OPEN_ATTEMPTS] } },
    data: { status },
  });
}

/**
 * A payment is under review (e.g. PayPal pending capture): keep the stock
 * held until the provider decides, instead of letting the hold expire.
 */
async function markPaymentProcessing(provider: PaymentProvider, providerReference: string) {
  const payment = await prisma.payment.findUnique({
    where: { provider_providerReference: { provider, providerReference } },
    select: { id: true, orderId: true },
  });
  if (!payment) return;
  await prisma.$transaction([
    prisma.payment.update({ where: { id: payment.id }, data: { status: "REQUIRES_ACTION" } }),
    prisma.order.updateMany({
      where: {
        id: payment.orderId,
        status: "PENDING",
        paymentStatus: { in: ["UNPAID", "FAILED"] },
      },
      data: { paymentStatus: "PENDING", expiresAt: null },
    }),
  ]);
}

/** A processing payment that then failed gets a short window to retry before the hold lapses. */
async function failProcessingPayment(
  provider: PaymentProvider,
  providerReference: string,
  reason: string,
) {
  const result = await markPaymentFailed({ provider, providerReference, reason });
  await prisma.order.updateMany({
    where: { id: result.orderId, status: "PENDING", expiresAt: null },
    data: { expiresAt: new Date(Date.now() + 15 * 60_000) },
  });
  return result;
}

/** The confirmation emails are outbox events written by markOrderPaid (delivered after commit). */
async function confirmPaid(result: Awaited<ReturnType<typeof markOrderPaid>>) {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: result.orderId },
    select: { publicToken: true },
  });
  return { state: "paid" as const, orderId: result.orderId, publicToken: order.publicToken };
}

// =============================================================================
// Stripe: Checkout Sessions with the Payment Element (ui_mode "elements")
// =============================================================================

function stripeLineItems(order: PayableOrder): Stripe.Checkout.SessionCreateParams.LineItem[] {
  const currency = order.currency.toLowerCase();
  const line = (name: string, amount: number, quantity = 1, description?: string) => ({
    quantity,
    price_data: {
      currency,
      unit_amount: amount,
      product_data: { name: name.slice(0, 250), ...(description ? { description } : {}) },
    },
  });
  return [
    ...order.items.map((item) =>
      line(item.productName, item.unitPrice, item.quantity, item.variantTitle),
    ),
    ...(order.shippingTotal > 0
      ? [
          line(
            `Shipping${order.shippingMethodName ? ` · ${order.shippingMethodName}` : ""}`,
            order.shippingTotal,
          ),
        ]
      : []),
    ...(order.taxTotal > 0 ? [line("Tax", order.taxTotal)] : []),
  ];
}

/**
 * Opens (or reuses) the Stripe Checkout Session for an order and returns the
 * client secret for the Payment Element. The session mirrors the server's
 * order totals exactly; a mismatch is refused rather than charged.
 */
export async function startStripePayment(orderId: string, now = new Date()) {
  if (!isStripeConfigured()) {
    throw new DomainError("UNAVAILABLE", "Card payments aren't available right now.");
  }
  const order = await loadPayableOrder(orderId, now);
  const stripe = getStripe();

  const previous = await prisma.payment.findMany({
    where: { orderId, provider: "STRIPE" },
    orderBy: { createdAt: "desc" },
  });
  const open = previous.find((payment) =>
    OPEN_ATTEMPTS.some((status) => status === payment.status),
  );
  if (open) {
    const session = await stripe.checkout.sessions.retrieve(open.providerReference);
    if (session.status === "complete") {
      const outcome = await applyStripeSession(session, { actorType: "CUSTOMER" });
      throw new DomainError(
        "INVALID_TRANSITION",
        outcome.state === "paid"
          ? "This order is already paid."
          : "This payment is being processed.",
      );
    }
    if (
      session.status === "open" &&
      session.amount_total === order.total &&
      session.client_secret
    ) {
      await setOrderProvider(order.id, "STRIPE");
      return { sessionId: session.id, clientSecret: session.client_secret };
    }
    if (session.status === "open")
      await stripe.checkout.sessions.expire(session.id).catch(() => null);
    await setPaymentStatus(open.providerReference, "STRIPE", "EXPIRED");
  }

  const attempt = previous.length + 1;
  const orderNumber = formatOrderNumber(order.orderNumber);
  const metadata = { orderId: order.id, orderNumber };
  // Discounts are already in our totals; a one-off coupon makes Stripe's match exactly.
  const coupon =
    order.discountTotal > 0
      ? await stripe.coupons.create(
          {
            amount_off: order.discountTotal,
            currency: order.currency.toLowerCase(),
            duration: "once",
            max_redemptions: 1,
            name: (order.discountCode ? `Code ${order.discountCode}` : "Discount").slice(0, 40),
            metadata,
          },
          // Idempotency key prefixes ("vv-…") are kept from before the VVRUE rebrand:
          // renaming them could let a retry create a second charge, coupon, or refund.
          { idempotencyKey: `vv-coupon:${order.id}:${attempt}` },
        )
      : null;

  const expiresAt = Math.max(
    order.expiresAt?.getTime() ?? 0,
    now.getTime() + STRIPE_MIN_SESSION_MS,
  );
  const session = await stripe.checkout.sessions.create(
    {
      ui_mode: "elements",
      mode: "payment",
      line_items: stripeLineItems(order),
      ...(coupon ? { discounts: [{ coupon: coupon.id }] } : {}),
      // Instant methods only (cards incl. Apple Pay / Google Pay, and Link), so stock
      // holds never outlive an unresolved bank transfer.
      allowed_payment_method_types: ["card", "link"],
      customer_email: order.email,
      client_reference_id: order.id,
      metadata,
      payment_intent_data: { metadata, description: `${orderNumber}` },
      return_url: siteUrl(`/orders/${order.publicToken}?session_id={CHECKOUT_SESSION_ID}`),
      expires_at: Math.floor(expiresAt / 1000),
    },
    { idempotencyKey: `vv-checkout-session:${order.id}:${attempt}` },
  );

  if (session.amount_total !== order.total || !session.client_secret) {
    await stripe.checkout.sessions.expire(session.id).catch(() => null);
    throw new Error(
      `Stripe session ${session.id} total ${session.amount_total} doesn't match order ${order.id} total ${order.total}`,
    );
  }
  await recordPaymentAttempt({
    orderId: order.id,
    provider: "STRIPE",
    providerReference: session.id,
  });
  await setOrderProvider(order.id, "STRIPE");
  return { sessionId: session.id, clientSecret: session.client_secret };
}

function paymentIntentId(session: Stripe.Checkout.Session) {
  const intent = session.payment_intent;
  return typeof intent === "string" ? intent : (intent?.id ?? undefined);
}

function paymentMethodType(session: Stripe.Checkout.Session) {
  const intent = session.payment_intent;
  if (intent && typeof intent !== "string") {
    const method = intent.payment_method;
    if (method && typeof method !== "string") return method.type;
  }
  return session.payment_method_types?.[0] ?? "card";
}

/** Applies a Checkout Session's state to the order (webhook or return-page sync). */
export async function applyStripeSession(
  session: Stripe.Checkout.Session,
  actor: { actorType: "WEBHOOK" | "CUSTOMER" | "SYSTEM" },
): Promise<PaymentOutcome> {
  const payment = await prisma.payment.findUnique({
    where: { provider_providerReference: { provider: "STRIPE", providerReference: session.id } },
    select: { orderId: true, order: { select: { publicToken: true } } },
  });
  const orderId = payment?.orderId ?? session.metadata?.orderId ?? session.client_reference_id;
  if (!orderId) throw new DomainError("NOT_FOUND", `No order for Stripe session ${session.id}`);
  const publicToken =
    payment?.order.publicToken ??
    (
      await prisma.order.findUniqueOrThrow({
        where: { id: orderId },
        select: { publicToken: true },
      })
    ).publicToken;

  if (session.status === "complete" && session.payment_status !== "unpaid") {
    if (session.amount_total === null || !session.currency) {
      throw new Error(`Stripe session ${session.id} has no amount`);
    }
    const result = await markOrderPaid({
      provider: "STRIPE",
      providerReference: session.id,
      providerPaymentId: paymentIntentId(session),
      amount: session.amount_total,
      currency: session.currency.toUpperCase(),
      methodType: paymentMethodType(session),
      orderId,
      actor,
    });
    return confirmPaid(result);
  }
  if (session.status === "complete") {
    await markPaymentProcessing("STRIPE", session.id);
    return { state: "processing", orderId, publicToken };
  }
  if (session.status === "expired") {
    await setPaymentStatus(session.id, "STRIPE", "EXPIRED");
    return { state: "expired", orderId, publicToken };
  }
  return { state: "open", orderId, publicToken };
}

/** Return-page check: asks Stripe directly (server-to-server) whether the session is paid. */
export async function syncStripeSession(sessionId: string) {
  const session = await getStripe().checkout.sessions.retrieve(sessionId, {
    expand: ["payment_intent.payment_method"],
  });
  return applyStripeSession(session, { actorType: "CUSTOMER" });
}

async function handleStripeRefund(refund: Stripe.Refund) {
  const intentId =
    typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id;
  if (!intentId) return "IGNORED" as const;
  const payment = await prisma.payment.findUnique({
    where: { provider_providerPaymentId: { provider: "STRIPE", providerPaymentId: intentId } },
    select: { id: true, orderId: true },
  });
  if (!payment) return "IGNORED" as const;

  // Our own refunds carry our id; link it if the webhook beat the API response.
  const ourId = refund.metadata?.refundId;
  if (ourId) {
    await prisma.refund.updateMany({
      where: { id: ourId, providerRefundId: null },
      data: { providerRefundId: refund.id },
    });
  }
  const existing = await prisma.refund.findUnique({ where: { providerRefundId: refund.id } });
  if (existing) {
    if (refund.status === "succeeded") {
      await markRefundSucceeded(refund.id);
    } else if (refund.status === "failed" || refund.status === "canceled") {
      await markRefundFailed(refund.id);
    }
    return "PROCESSED" as const;
  }
  if (refund.status === "failed" || refund.status === "canceled") return "IGNORED" as const;
  // Refund made in the Stripe Dashboard: record it so totals and status stay true.
  await recordRefund({
    orderId: payment.orderId,
    paymentId: payment.id,
    amount: refund.amount,
    reason: refund.reason ?? "Refunded in Stripe",
    providerRefundId: refund.id,
    status: refund.status === "succeeded" ? "SUCCEEDED" : "PENDING",
    actor: { actorType: "WEBHOOK" },
  });
  return "PROCESSED" as const;
}

/** Processes one verified Stripe event. Returns whether it changed anything. */
export async function handleStripeEvent(event: Stripe.Event): Promise<"PROCESSED" | "IGNORED"> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await applyStripeSession(event.data.object, { actorType: "WEBHOOK" });
      return "PROCESSED";
    case "checkout.session.async_payment_failed":
      await failProcessingPayment("STRIPE", event.data.object.id, "Payment failed");
      return "PROCESSED";
    case "checkout.session.expired":
      await setPaymentStatus(event.data.object.id, "STRIPE", "EXPIRED");
      return "PROCESSED";
    case "payment_intent.payment_failed": {
      const orderId = event.data.object.metadata?.orderId;
      if (!orderId) return "IGNORED";
      const open = await prisma.payment.findFirst({
        where: { orderId, provider: "STRIPE", status: { in: ["PENDING", "REQUIRES_ACTION"] } },
        orderBy: { createdAt: "desc" },
      });
      if (!open) return "IGNORED";
      // The shopper can try another card on the same session; this records the decline.
      await markPaymentFailed({
        provider: "STRIPE",
        providerReference: open.providerReference,
        reason: event.data.object.last_payment_error?.message ?? "Payment declined",
      });
      return "PROCESSED";
    }
    case "refund.created":
    case "refund.updated":
      return handleStripeRefund(event.data.object);
    default:
      return "IGNORED";
  }
}

// =============================================================================
// PayPal: Orders API v2 (buttons on the VVRUE checkout, server-side capture)
// =============================================================================

/** Creates (or reuses) the PayPal order for one of our orders and returns its id. */
export async function startPayPalPayment(orderId: string, now = new Date()) {
  if (!isPayPalConfigured())
    throw new DomainError("UNAVAILABLE", "PayPal isn't available right now.");
  const order = await loadPayableOrder(orderId, now);
  const previous = await prisma.payment.findMany({
    where: { orderId, provider: "PAYPAL" },
    orderBy: { createdAt: "desc" },
  });
  const open = previous.find((payment) =>
    OPEN_ATTEMPTS.some((status) => status === payment.status),
  );
  if (open && open.amount === order.total) {
    const existing = await paypal.getOrder(open.providerReference).catch(() => null);
    if (existing && (existing.status === "CREATED" || existing.status === "APPROVED")) {
      await setOrderProvider(order.id, "PAYPAL");
      return { paypalOrderId: existing.id };
    }
  }
  if (open) await setPaymentStatus(open.providerReference, "PAYPAL", "EXPIRED");

  const store = await getSetting("store");
  const money = (minor: number) => ({
    currency_code: order.currency,
    value: toProviderDecimal(minor, order.currency),
  });
  const shipping = order.addresses.find((address) => address.type === "SHIPPING");
  const orderNumber = formatOrderNumber(order.orderNumber);
  const attempt = previous.length + 1;
  const created = await paypal.createOrder(
    {
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: orderNumber,
          custom_id: order.id,
          invoice_id: `${orderNumber}-${attempt}`,
          description: `${store.name} order ${orderNumber}`.slice(0, 127),
          amount: {
            ...money(order.total),
            breakdown: {
              item_total: money(order.subtotal),
              shipping: money(order.shippingTotal),
              tax_total: money(order.taxTotal),
              discount: money(order.discountTotal),
            },
          },
          items: order.items.map((item) => ({
            name: item.productName.slice(0, 127),
            description: item.variantTitle.slice(0, 127),
            sku: item.sku.slice(0, 127),
            quantity: String(item.quantity),
            unit_amount: money(item.unitPrice),
            category: "PHYSICAL_GOODS",
          })),
          ...(shipping
            ? {
                shipping: {
                  name: {
                    full_name: `${shipping.firstName} ${shipping.lastName}`.trim().slice(0, 300),
                  },
                  address: {
                    address_line_1: shipping.line1,
                    ...(shipping.line2 ? { address_line_2: shipping.line2 } : {}),
                    admin_area_2: shipping.city,
                    ...(shipping.region ? { admin_area_1: shipping.region } : {}),
                    postal_code: shipping.postalCode,
                    country_code: shipping.country,
                  },
                },
              }
            : {}),
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: store.name.slice(0, 127),
            // We already have the address: PayPal shows it and doesn't let it change.
            shipping_preference: shipping ? "SET_PROVIDED_ADDRESS" : "NO_SHIPPING",
            user_action: "PAY_NOW",
            return_url: siteUrl(`/orders/${order.publicToken}`),
            cancel_url: siteUrl("/checkout?paypal=cancelled"),
          },
          email_address: order.email,
        },
      },
    },
    `vv-paypal-order:${order.id}:${attempt}`,
  );
  const amount = created.purchase_units?.[0]?.amount;
  if (amount && fromProviderDecimal(amount.value, amount.currency_code) !== order.total) {
    throw new Error(
      `PayPal order ${created.id} total ${amount.value} doesn't match order ${order.id}`,
    );
  }
  await recordPaymentAttempt({
    orderId: order.id,
    provider: "PAYPAL",
    providerReference: created.id,
  });
  await setOrderProvider(order.id, "PAYPAL");
  return { paypalOrderId: created.id };
}

function firstCapture(order: {
  purchase_units?: Array<{ payments?: { captures?: PayPalCapture[] } }>;
}) {
  return order.purchase_units?.[0]?.payments?.captures?.[0] ?? null;
}

async function applyPayPalCapture(
  paypalOrderId: string,
  capture: PayPalCapture,
  actor: { actorType: "WEBHOOK" | "CUSTOMER" },
): Promise<PaymentOutcome> {
  const payment = await prisma.payment.findUnique({
    where: { provider_providerReference: { provider: "PAYPAL", providerReference: paypalOrderId } },
    select: { orderId: true, order: { select: { publicToken: true } } },
  });
  const orderId = payment?.orderId ?? capture.custom_id;
  if (!orderId) throw new DomainError("NOT_FOUND", `No order for PayPal order ${paypalOrderId}`);
  const publicToken =
    payment?.order.publicToken ??
    (
      await prisma.order.findUniqueOrThrow({
        where: { id: orderId },
        select: { publicToken: true },
      })
    ).publicToken;

  switch (capture.status) {
    case "COMPLETED":
    case "PARTIALLY_REFUNDED":
    case "REFUNDED": {
      const result = await markOrderPaid({
        provider: "PAYPAL",
        providerReference: paypalOrderId,
        providerPaymentId: capture.id,
        amount: fromProviderDecimal(capture.amount.value, capture.amount.currency_code),
        currency: capture.amount.currency_code,
        methodType: "paypal",
        orderId,
        actor,
      });
      return confirmPaid(result);
    }
    case "PENDING":
      await markPaymentProcessing("PAYPAL", paypalOrderId);
      return { state: "processing", orderId, publicToken };
    default:
      await failProcessingPayment(
        "PAYPAL",
        paypalOrderId,
        capture.status_details?.reason ?? `Capture ${capture.status.toLowerCase()}`,
      );
      return {
        state: "failed",
        orderId,
        publicToken,
        message: "PayPal declined the payment. Try another payment method.",
      };
  }
}

/**
 * Captures an approved PayPal order for one of our orders. `orderId` comes
 * from the shopper's own checkout, so a PayPal order id from elsewhere can't
 * be attached to it.
 */
export async function capturePayPalPayment(orderId: string, paypalOrderId: string) {
  const payment = await prisma.payment.findUnique({
    where: { provider_providerReference: { provider: "PAYPAL", providerReference: paypalOrderId } },
    select: { orderId: true, status: true },
  });
  if (!payment || payment.orderId !== orderId) {
    throw new DomainError("NOT_FOUND", "That PayPal payment doesn't belong to this checkout.");
  }
  if (payment.status !== "SUCCEEDED") await loadPayableOrder(orderId);

  // Verify the PayPal order against ours (identity, amount, currency) before
  // moving any money. The client's onApprove alone never marks anything paid.
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { total: true, currency: true },
  });
  const remote = await paypal.getOrder(paypalOrderId);
  const unit = remote.purchase_units?.[0];
  if (unit?.custom_id && unit.custom_id !== orderId) {
    throw new DomainError("CONFLICT", "That PayPal payment doesn't match this order.");
  }
  const remoteAmount = unit?.amount;
  if (
    !remoteAmount ||
    remoteAmount.currency_code !== order.currency ||
    fromProviderDecimal(remoteAmount.value, remoteAmount.currency_code) !== order.total
  ) {
    if (payment.status !== "SUCCEEDED") {
      await prisma.payment.updateMany({
        where: {
          provider: "PAYPAL",
          providerReference: paypalOrderId,
          status: { not: "SUCCEEDED" },
        },
        data: {
          status: "FAILED",
          failureReason: "PayPal amount or currency doesn't match the order",
        },
      });
    }
    throw new DomainError(
      "CONFLICT",
      "The PayPal amount doesn't match your order, so nothing was charged. Please try again.",
    );
  }
  const existingCapture = firstCapture(remote);
  if (remote.status === "COMPLETED" && existingCapture) {
    return applyPayPalCapture(paypalOrderId, existingCapture, { actorType: "CUSTOMER" });
  }
  if (remote.status !== "APPROVED") {
    throw new DomainError("CONFLICT", "PayPal hasn't approved this payment yet.");
  }

  let result;
  try {
    result = await paypal.captureOrder(paypalOrderId, `vv-paypal-capture:${paypalOrderId}`);
  } catch (error) {
    if (error instanceof PayPalError && error.issues.includes("ORDER_ALREADY_CAPTURED")) {
      result = await paypal.getOrder(paypalOrderId);
    } else if (error instanceof PayPalError && error.issues.includes("INSTRUMENT_DECLINED")) {
      // PayPal's guidance: let the buyer pick another funding source and retry.
      return { state: "retry" as const };
    } else {
      throw error;
    }
  }
  const capture = firstCapture(result);
  if (!capture) {
    throw new DomainError("CONFLICT", "PayPal hasn't approved this payment yet.");
  }
  return applyPayPalCapture(paypalOrderId, capture, { actorType: "CUSTOMER" });
}

type PayPalWebhookEvent = {
  id: string;
  event_type: string;
  resource: Record<string, unknown>;
};

function captureIdFromLinks(links: unknown) {
  if (!Array.isArray(links)) return null;
  for (const link of links as Array<{ rel?: string; href?: string }>) {
    if (link.rel === "up" && link.href) {
      const match = /\/captures\/([^/?]+)/.exec(link.href);
      if (match?.[1]) return match[1];
    }
  }
  return null;
}

/** Processes one verified PayPal webhook event. */
export async function handlePayPalEvent(
  event: PayPalWebhookEvent,
): Promise<"PROCESSED" | "IGNORED"> {
  switch (event.event_type) {
    case "PAYMENT.CAPTURE.COMPLETED":
    case "PAYMENT.CAPTURE.PENDING":
    case "PAYMENT.CAPTURE.DENIED":
    case "PAYMENT.CAPTURE.DECLINED": {
      const capture = event.resource as unknown as PayPalCapture;
      const paypalOrderId = capture.supplementary_data?.related_ids?.order_id;
      if (!paypalOrderId) return "IGNORED";
      const known = await prisma.payment.findUnique({
        where: {
          provider_providerReference: { provider: "PAYPAL", providerReference: paypalOrderId },
        },
        select: { id: true },
      });
      if (!known && !capture.custom_id) return "IGNORED";
      await applyPayPalCapture(paypalOrderId, capture, { actorType: "WEBHOOK" });
      return "PROCESSED";
    }
    case "CHECKOUT.ORDER.APPROVED": {
      // Backup for a shopper who approved but closed the page before we captured.
      const paypalOrderId = String(event.resource.id ?? "");
      const payment = await prisma.payment.findUnique({
        where: {
          provider_providerReference: { provider: "PAYPAL", providerReference: paypalOrderId },
        },
        select: { orderId: true, status: true },
      });
      if (!payment || payment.status === "SUCCEEDED") return "IGNORED";
      await capturePayPalPayment(payment.orderId, paypalOrderId).catch((error: unknown) => {
        if (error instanceof DomainError) return null;
        throw error;
      });
      return "PROCESSED";
    }
    case "CHECKOUT.ORDER.VOIDED": {
      // The PayPal order was voided (buyer abandoned it, or it lapsed): that attempt is over.
      const paypalOrderId = String(event.resource.id ?? "");
      const { count } = await prisma.payment.updateMany({
        where: {
          provider: "PAYPAL",
          providerReference: paypalOrderId,
          status: { in: [...OPEN_ATTEMPTS] },
        },
        data: { status: "CANCELLED" },
      });
      return count > 0 ? "PROCESSED" : "IGNORED";
    }
    case "PAYMENT.CAPTURE.REFUNDED":
    case "PAYMENT.CAPTURE.REVERSED": {
      const refund = event.resource as {
        id?: string;
        status?: string;
        amount?: { currency_code: string; value: string };
        custom_id?: string;
        links?: unknown;
      };
      const captureId = captureIdFromLinks(refund.links);
      if (!refund.id || !refund.amount || !captureId) return "IGNORED";
      const payment = await prisma.payment.findUnique({
        where: { provider_providerPaymentId: { provider: "PAYPAL", providerPaymentId: captureId } },
        select: { id: true, orderId: true },
      });
      if (!payment) return "IGNORED";
      if (refund.custom_id) {
        await prisma.refund.updateMany({
          where: { id: refund.custom_id, providerRefundId: null },
          data: { providerRefundId: refund.id },
        });
      }
      const existing = await prisma.refund.findUnique({ where: { providerRefundId: refund.id } });
      if (existing) {
        if (refund.status === "COMPLETED") {
          await markRefundSucceeded(refund.id);
        }
        return "PROCESSED";
      }
      const reversed = event.event_type === "PAYMENT.CAPTURE.REVERSED";
      // A completed refund queues its customer email; a reversal doesn't (see applySucceededRefund).
      await recordRefund({
        orderId: payment.orderId,
        paymentId: payment.id,
        amount: fromProviderDecimal(refund.amount.value, refund.amount.currency_code),
        reason: reversed ? REVERSAL_REASON : "Refunded in PayPal",
        providerRefundId: refund.id,
        status: refund.status === "COMPLETED" ? "SUCCEEDED" : "PENDING",
        actor: { actorType: "WEBHOOK" },
      });
      if (reversed) {
        // A reversal (chargeback/dispute) isn't the shop's refund: flag it for a person.
        const order = await prisma.order.findUniqueOrThrow({
          where: { id: payment.orderId },
          select: { attentionReason: true },
        });
        const note = `PayPal reversed ${refund.amount.value} ${refund.amount.currency_code} (dispute or chargeback).`;
        await prisma.order.update({
          where: { id: payment.orderId },
          data: {
            requiresAttention: true,
            attentionReason: order.attentionReason ? `${order.attentionReason}\n${note}` : note,
          },
        });
      }
      return "PROCESSED";
    }
    default:
      return "IGNORED";
  }
}

/**
 * PayPal's redirect fallback returns the buyer to the order page with
 * `?token=<PayPal order id>`. Capture there, with the same verification as
 * the popup flow, if that PayPal order belongs to this order.
 */
export async function capturePayPalReturn(publicToken: string, paypalOrderId: string) {
  const payment = await prisma.payment.findUnique({
    where: { provider_providerReference: { provider: "PAYPAL", providerReference: paypalOrderId } },
    select: { orderId: true, status: true, order: { select: { publicToken: true } } },
  });
  if (!payment || payment.order.publicToken !== publicToken || payment.status === "SUCCEEDED") {
    return null;
  }
  return capturePayPalPayment(payment.orderId, paypalOrderId);
}

// =============================================================================
// Shared: refunds and cleanup
// =============================================================================

/**
 * Refunds (part of) an order through the provider that took the payment.
 * The refund is recorded first (PENDING) so a crash between our database and
 * the provider can't lose it; the provider call is idempotent on our id.
 * Stock isn't restocked here; returned goods go through fulfillment (RETURNED).
 */
export async function refundOrderPayment(input: {
  orderId: string;
  amount: number;
  reason?: string;
  adminUserId: string | null;
}) {
  const refund = await recordRefund({
    orderId: input.orderId,
    amount: input.amount,
    reason: input.reason,
    status: "PENDING",
    actor: { actorType: "ADMIN", adminUserId: input.adminUserId ?? undefined },
  });
  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: refund.paymentId } });
  if (!payment.providerPaymentId) {
    await prisma.refund.update({
      where: { id: refund.id },
      data: { status: "FAILED", processedAt: new Date() },
    });
    throw new DomainError("CONFLICT", "This payment has no provider reference to refund.");
  }

  let providerRefundId: string;
  let status: "succeeded" | "pending" | "failed";
  try {
    if (payment.provider === "STRIPE") {
      const result = await getStripe().refunds.create(
        {
          payment_intent: payment.providerPaymentId,
          amount: input.amount,
          reason: "requested_by_customer",
          metadata: { refundId: refund.id, orderId: input.orderId },
        },
        { idempotencyKey: `vv-refund:${refund.id}` },
      );
      providerRefundId = result.id;
      status =
        result.status === "succeeded"
          ? "succeeded"
          : result.status === "failed" || result.status === "canceled"
            ? "failed"
            : "pending";
    } else {
      const result = await paypal.refundCapture(
        payment.providerPaymentId,
        {
          amount: {
            currency_code: payment.currency,
            value: toProviderDecimal(input.amount, payment.currency),
          },
          custom_id: refund.id,
          ...(input.reason ? { note_to_payer: input.reason.slice(0, 255) } : {}),
        },
        `vv-refund:${refund.id}`,
      );
      providerRefundId = result.id;
      status =
        result.status === "COMPLETED"
          ? "succeeded"
          : result.status === "PENDING"
            ? "pending"
            : "failed";
    }
  } catch (error) {
    await prisma.refund.update({
      where: { id: refund.id },
      data: { status: "FAILED", processedAt: new Date() },
    });
    logger.error("[payments] refund failed", error);
    throw new DomainError(
      "UNAVAILABLE",
      "The payment provider couldn't process the refund. Nothing was refunded.",
    );
  }

  await prisma.refund.updateMany({
    where: { id: refund.id, providerRefundId: null },
    data: { providerRefundId },
  });
  if (status === "succeeded") {
    await markRefundSucceeded(providerRefundId);
  } else if (status === "failed") {
    await markRefundFailed(providerRefundId);
  }
  return prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
}

/**
 * Closes provider sessions for checkouts that ended (expired, cancelled, or
 * superseded) so they can't be paid afterwards. Best effort and repeatable.
 */
export async function closeStalePaymentSessions(limit = 50) {
  const stale = await prisma.payment.findMany({
    where: {
      status: { in: [...OPEN_ATTEMPTS] },
      order: { status: "CANCELLED" },
    },
    select: { id: true, provider: true, providerReference: true },
    take: limit,
  });
  let closed = 0;
  for (const payment of stale) {
    if (payment.provider === "STRIPE" && isStripeConfigured()) {
      try {
        const session = await getStripe().checkout.sessions.expire(payment.providerReference);
        if (session.status === "complete") {
          await applyStripeSession(session, { actorType: "SYSTEM" });
          continue;
        }
      } catch (error) {
        // Already expired or completed: look at it before deciding.
        const session = await getStripe()
          .checkout.sessions.retrieve(payment.providerReference)
          .catch(() => null);
        if (session?.status === "complete") {
          await applyStripeSession(session, { actorType: "SYSTEM" });
          continue;
        }
        if (session?.status !== "expired") {
          logger.error(
            "[payments] couldn't close Stripe session",
            payment.providerReference,
            error,
          );
          continue;
        }
      }
    }
    // PayPal orders lapse on their own; we refuse to capture them once cancelled.
    await prisma.payment.update({ where: { id: payment.id }, data: { status: "CANCELLED" } });
    closed += 1;
  }
  return closed;
}

/** Which providers can take payments right now (settings ∩ configured keys). */
export async function availableProviders() {
  const { providers } = await getSetting("payments");
  return providers.filter((provider) =>
    provider === "STRIPE" ? isStripeConfigured() : isPayPalConfigured(),
  );
}
