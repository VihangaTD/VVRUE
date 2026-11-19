import "server-only";

import { logger } from "@/lib/observability/logger";
import { getAdminNotificationEmail, getEmailBrand, siteUrl } from "@/lib/email/brand";
import { renderEmail, renderPreview, type TemplateKey } from "@/lib/email/render";
import { EmailDeliveryError, isEmailConfigured, resendClient, sendEmail } from "@/lib/email/send";
import type { EmailLine, EmailTotal } from "@/lib/email/components";
import { prisma } from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { formatPrice } from "@/lib/format/currency";
import { formatDateTime, formatLongDate } from "@/lib/format/date";
import { formatOrderNumber } from "@/lib/format/order-status";
import { PROVIDER_LABEL, REVERSAL_REASON } from "@/lib/format/payment-state";
import {
  processOutbox,
  requeueOutboxEvent,
  type OutboxEventRecord,
  type OutboxHandlers,
} from "@/lib/services/outbox";
import { isReviewTokenConfigured } from "@/lib/reviews/tokens";
import { issueReviewInvitations } from "@/lib/services/reviews";
import { getSetting } from "@/lib/services/settings";

/**
 * Transactional notifications. Every one starts as an outbox event written in
 * the same transaction as the change (payment verified, shipment shipped…),
 * then a handler here renders the React Email template and sends it with
 * Resend. Sending is idempotent per email (EmailEvent + Resend idempotency
 * keys), so retries never duplicate an order or shipping email, and a provider
 * outage only delays the email: the order itself is never affected.
 */

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

type Delivery = { template: TemplateKey; to: string; status: "sent" | "duplicate" };

async function deliver(
  message: Parameters<typeof sendEmail>[0] & { template: TemplateKey },
): Promise<Delivery> {
  const result = await sendEmail(message);
  if (result.status === "not_configured") {
    throw new EmailDeliveryError(
      "Email isn't configured (RESEND_API_KEY / EMAIL_FROM). Configure it, then retry.",
      true,
    );
  }
  return { template: message.template, to: message.to, status: result.status };
}

/** Runs every send even if one fails, then reports (transient errors win, so it's retried). */
async function deliverAll(tasks: Array<() => Promise<Delivery | string>>) {
  const notes: string[] = [];
  const errors: unknown[] = [];
  for (const task of tasks) {
    try {
      const outcome = await task();
      notes.push(
        typeof outcome === "string"
          ? outcome
          : `${outcome.template} ${outcome.status === "sent" ? "sent" : "already sent"} to ${outcome.to}`,
      );
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) {
    const transient = errors.find(
      (error) => !(error instanceof EmailDeliveryError && error.permanent),
    );
    throw transient ?? errors[0];
  }
  return notes.join("; ");
}

function payloadField(event: OutboxEventRecord, key: string): string | null {
  const payload = event.payload;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const value = (payload as Record<string, unknown>)[key];
    return typeof value === "string" ? value : null;
  }
  return null;
}

/** Product images only when email clients can show them (absolute https, not SVG). */
function emailImage(url: string | null) {
  if (!url) return null;
  try {
    const absolute = new URL(url, env.NEXT_PUBLIC_SITE_URL);
    if (absolute.protocol !== "https:" || absolute.pathname.toLowerCase().endsWith(".svg")) {
      return null;
    }
    return absolute.toString();
  } catch {
    return null;
  }
}

async function loadOrder(orderId: string) {
  return prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: { orderBy: { createdAt: "asc" } },
      addresses: true,
      payments: { where: { status: "SUCCEEDED" }, orderBy: { succeededAt: "desc" }, take: 1 },
      shipments: { where: { status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" } },
    },
  });
}

type LoadedOrder = NonNullable<Awaited<ReturnType<typeof loadOrder>>>;

function orderView(order: LoadedOrder) {
  const money = (amount: number) => formatPrice(amount, order.currency);
  const shipping = order.addresses.find((address) => address.type === "SHIPPING");
  const lines: EmailLine[] = order.items.map((item) => ({
    name: item.productName,
    size: item.size,
    color: item.color,
    quantity: item.quantity,
    total: money(item.lineSubtotal),
    imageUrl: emailImage(item.imageUrl),
  }));
  const totals: EmailTotal[] = [
    { label: "Subtotal", value: money(order.subtotal) },
    ...(order.discountTotal
      ? [
          {
            label: `Discount${order.discountCode ? ` (${order.discountCode})` : ""}`,
            value: `−${money(order.discountTotal)}`,
          },
        ]
      : []),
    { label: "Shipping", value: order.shippingTotal ? money(order.shippingTotal) : "Free" },
    ...(order.taxTotal ? [{ label: "Tax", value: money(order.taxTotal) }] : []),
    { label: "Total", value: money(order.total), strong: true },
  ];
  const shippingAddress = shipping
    ? [
        `${shipping.firstName} ${shipping.lastName}`.trim(),
        ...(shipping.company ? [shipping.company] : []),
        [shipping.line1, shipping.line2].filter(Boolean).join(", "),
        `${shipping.city}${shipping.region ? `, ${shipping.region}` : ""} ${shipping.postalCode}`.trim(),
        shipping.country,
      ]
    : [];
  const provider = order.payments[0]?.provider ?? order.paymentProvider;
  return {
    money,
    orderNumber: formatOrderNumber(order.orderNumber),
    firstName: shipping?.firstName ?? "",
    customerName: shipping ? `${shipping.firstName} ${shipping.lastName}`.trim() : order.email,
    shipTo: shipping
      ? [shipping.city, shipping.region, shipping.country].filter(Boolean).join(", ")
      : "—",
    orderUrl: siteUrl(`/orders/${order.publicToken}`),
    lines,
    totals,
    shippingAddress,
    paymentMethod: provider ? PROVIDER_LABEL[provider] : null,
  };
}

async function supportReplyTo() {
  return (await getSetting("store")).supportEmail;
}

// -----------------------------------------------------------------------------
// Handlers
// -----------------------------------------------------------------------------

async function onOrderPaid(event: OutboxEventRecord) {
  const order = await loadOrder(event.aggregateId);
  if (!order || !order.paidAt) return "Skipped: order not paid";
  const [brand, adminEmail, replyTo] = await Promise.all([
    getEmailBrand(),
    getAdminNotificationEmail(),
    supportReplyTo(),
  ]);
  const view = orderView(order);
  return deliverAll([
    async () => {
      const email = await renderEmail("order-confirmation", {
        brand,
        firstName: view.firstName,
        orderNumber: view.orderNumber,
        placedAt: formatLongDate(order.placedAt),
        orderUrl: view.orderUrl,
        lines: view.lines,
        totals: view.totals,
        shippingAddress: view.shippingAddress,
        shippingMethod: order.shippingMethodName,
        paymentMethod: view.paymentMethod,
      });
      return deliver({
        idempotencyKey: `order-confirmation:${order.id}`,
        template: "order-confirmation",
        to: order.email,
        ...email,
        orderId: order.id,
        replyTo,
      });
    },
    async () => {
      if (!adminEmail) return "No store notification address set; skipped the new-order email";
      const email = await renderEmail("admin-new-order", {
        brand,
        orderNumber: view.orderNumber,
        customerName: view.customerName,
        customerEmail: order.email,
        total: view.money(order.total),
        paymentMethod: view.paymentMethod,
        shippingMethod: order.shippingMethodName,
        shipTo: view.shipTo,
        lines: view.lines,
        totals: view.totals,
        adminUrl: siteUrl(`/admin/orders/${order.id}`),
        attention: order.requiresAttention ? order.attentionReason : null,
      });
      return deliver({
        idempotencyKey: `admin-new-order:${order.id}`,
        template: "admin-new-order",
        to: adminEmail,
        ...email,
        orderId: order.id,
        replyTo: order.email,
      });
    },
  ]);
}

async function onPaymentFailed(event: OutboxEventRecord) {
  const orderId = payloadField(event, "orderId") ?? event.orderId;
  const order = orderId ? await loadOrder(orderId) : null;
  if (!order) return "Skipped: order not found";
  // Paid (or cancelled) since: the email would be wrong now.
  if (order.status !== "PENDING" || order.paymentStatus !== "FAILED") {
    return "Skipped: the order was paid or closed since";
  }
  const brand = await getEmailBrand();
  const view = orderView(order);
  const provider = payloadField(event, "provider");
  const email = await renderEmail("payment-failed", {
    brand,
    firstName: view.firstName,
    orderNumber: view.orderNumber,
    total: view.money(order.total),
    provider:
      provider === "PAYPAL"
        ? "PayPal"
        : provider === "STRIPE"
          ? "Your card issuer"
          : "Your payment provider",
    orderUrl: view.orderUrl,
    holdUntil:
      order.expiresAt && order.expiresAt > new Date() ? formatDateTime(order.expiresAt) : null,
  });
  const outcome = await deliver({
    idempotencyKey: `payment-failed:${event.aggregateId}`,
    template: "payment-failed",
    to: order.email,
    ...email,
    orderId: order.id,
    replyTo: await supportReplyTo(),
  });
  return `${outcome.template} ${outcome.status} to ${outcome.to}`;
}

async function shipmentContext(event: OutboxEventRecord) {
  const shipment = await prisma.shipment.findUnique({ where: { id: event.aggregateId } });
  if (!shipment) return null;
  const order = await loadOrder(shipment.orderId);
  return order ? { shipment, order } : null;
}

async function sendShippingEmail(event: OutboxEventRecord, updated: boolean) {
  const context = await shipmentContext(event);
  if (!context) return "Skipped: shipment not found";
  const { shipment, order } = context;
  if (shipment.status === "CANCELLED" || order.status === "CANCELLED") {
    return "Skipped: shipment was voided";
  }
  if (updated && shipment.status === "PENDING") {
    return "Not shipped yet: the shipping email will carry this tracking number";
  }
  if (!shipment.trackingNumber) return "Skipped: no tracking number";
  const brand = await getEmailBrand();
  const view = orderView(order);
  const email = await renderEmail("shipping-confirmation", {
    brand,
    firstName: view.firstName,
    orderNumber: view.orderNumber,
    orderUrl: view.orderUrl,
    carrier: shipment.carrier ?? "the carrier",
    trackingNumber: shipment.trackingNumber,
    trackingUrl: shipment.trackingUrl,
    lines: view.lines,
    shippingAddress: view.shippingAddress,
    updated,
  });
  const outcome = await deliver({
    idempotencyKey: updated
      ? `shipping-update:${shipment.id}:${shipment.trackingNumber}`
      : `shipping-confirmation:${shipment.id}`,
    template: "shipping-confirmation",
    to: order.email,
    ...email,
    orderId: order.id,
    replyTo: await supportReplyTo(),
  });
  return `${updated ? "Updated tracking" : "Shipping confirmation"} ${outcome.status === "sent" ? "sent" : "already sent"} to ${outcome.to}`;
}

async function onShipmentCreated(event: OutboxEventRecord) {
  const context = await shipmentContext(event);
  if (!context) return "Skipped: shipment not found";
  // Tracking is recorded now; the customer hears about it when the parcel is
  // handed to the carrier (shipment.shipped), so no email promises a parcel
  // that isn't moving yet.
  return context.shipment.status === "PENDING"
    ? "Tracking saved; the customer is emailed when the order is marked shipped"
    : "Tracking saved";
}

async function onDelivered(event: OutboxEventRecord) {
  const orderId = payloadField(event, "orderId") ?? event.orderId;
  const order = orderId ? await loadOrder(orderId) : null;
  if (!order) return "Skipped: order not found";
  if (order.fulfillmentStatus !== "DELIVERED") return "Skipped: no longer marked delivered";
  const shipment = order.shipments[0] ?? null;
  const brand = await getEmailBrand();
  const view = orderView(order);
  const email = await renderEmail("delivery-confirmation", {
    brand,
    firstName: view.firstName,
    orderNumber: view.orderNumber,
    orderUrl: view.orderUrl,
    carrier: shipment?.carrier ?? null,
    trackingNumber: shipment?.trackingNumber ?? null,
  });
  const outcome = await deliver({
    idempotencyKey: `delivery-confirmation:${order.id}`,
    template: "delivery-confirmation",
    to: order.email,
    ...email,
    orderId: order.id,
    replyTo: await supportReplyTo(),
  });
  return `Delivery confirmation ${outcome.status} to ${outcome.to}`;
}

async function onOrderCancelled(event: OutboxEventRecord) {
  const order = await loadOrder(event.aggregateId);
  if (!order || order.status !== "CANCELLED") return "Skipped: order not cancelled";
  const brand = await getEmailBrand();
  const view = orderView(order);
  const refundNote =
    order.paymentStatus === "REFUNDED"
      ? "Your payment has been refunded in full."
      : order.paidAt
        ? "Your payment will be refunded to the original method; you'll get a separate email once it's done."
        : "Nothing was charged.";
  const email = await renderEmail("order-cancelled", {
    brand,
    firstName: view.firstName,
    orderNumber: view.orderNumber,
    orderUrl: view.orderUrl,
    refundNote,
  });
  const outcome = await deliver({
    idempotencyKey: `order-cancelled:${order.id}`,
    template: "order-cancelled",
    to: order.email,
    ...email,
    orderId: order.id,
    replyTo: await supportReplyTo(),
  });
  return `Cancellation email ${outcome.status} to ${outcome.to}`;
}

async function onRefund(event: OutboxEventRecord) {
  const refund = await prisma.refund.findUnique({
    where: { id: event.aggregateId },
    include: { payment: { select: { provider: true } } },
  });
  if (!refund || refund.status !== "SUCCEEDED") return "Skipped: refund not completed";
  if (refund.reason === REVERSAL_REASON) return "Skipped: reversals aren't announced as refunds";
  const order = await loadOrder(refund.orderId);
  if (!order) return "Skipped: order not found";
  const brand = await getEmailBrand();
  const view = orderView(order);
  const email = await renderEmail("refund", {
    brand,
    firstName: view.firstName,
    orderNumber: view.orderNumber,
    orderUrl: view.orderUrl,
    amount: formatPrice(refund.amount, refund.currency),
    totalRefunded: view.money(order.amountRefunded),
    fullRefund: order.amountRefunded >= order.total,
    provider: PROVIDER_LABEL[refund.payment.provider],
    reason: refund.reason,
  });
  const outcome = await deliver({
    idempotencyKey: `refund:${refund.id}`,
    template: "refund",
    to: order.email,
    ...email,
    orderId: order.id,
    replyTo: await supportReplyTo(),
  });
  return `Refund email ${outcome.status} to ${outcome.to}`;
}

async function onReviewInvitation(event: OutboxEventRecord) {
  const order = await loadOrder(event.aggregateId);
  if (!order) return "Skipped: order not found";
  const settings = await getSetting("reviews");
  if (!settings.acceptReviews || !settings.sendInvitations) {
    return "Skipped: review invitations are turned off";
  }
  if (order.fulfillmentStatus !== "DELIVERED" || order.status !== "COMPLETED") {
    return "Skipped: the order was returned or changed";
  }
  if (!isReviewTokenConfigured()) {
    throw new EmailDeliveryError(
      "Review links can't be signed: set REVIEW_TOKEN_SECRET (or AUTH_SECRET), then retry.",
      true,
    );
  }
  // One single-use, expiring link per purchased product (reused on retries).
  const invitations = (await issueReviewInvitations(order.id)).filter(
    (entry) => !entry.invitation.usedAt,
  );
  if (invitations.length === 0) return "Skipped: nothing left to review";
  const brand = await getEmailBrand();
  const view = orderView(order);
  const email = await renderEmail("review-invitation", {
    brand,
    firstName: view.firstName,
    orderNumber: view.orderNumber,
    products: invitations.map((entry) => ({
      name: entry.item.productName,
      variant: `${entry.item.color} · ${entry.item.size}`,
      reviewUrl: siteUrl(`/reviews/write?token=${encodeURIComponent(entry.token)}`),
      imageUrl: emailImage(entry.item.imageUrl),
    })),
    expiresOn: formatLongDate(invitations[0]!.invitation.expiresAt),
  });
  const outcome = await deliver({
    idempotencyKey: `review-invitation:${order.id}`,
    template: "review-invitation",
    to: order.email,
    ...email,
    orderId: order.id,
    replyTo: await supportReplyTo(),
  });
  return `Review invitation ${outcome.status} to ${outcome.to}`;
}

async function onContactSubmitted(event: OutboxEventRecord) {
  const message = await prisma.contactMessage.findUnique({ where: { id: event.aggregateId } });
  if (!message) return "Skipped: message not found";
  const adminEmail = await getAdminNotificationEmail();
  if (!adminEmail) {
    throw new EmailDeliveryError(
      "No store notification address (ADMIN_NOTIFICATION_EMAIL or Settings → Store → Notification email). The message is saved; set one, then retry.",
      true,
    );
  }
  const brand = await getEmailBrand();
  const email = await renderEmail("contact-notification", {
    brand,
    name: message.name,
    email: message.email,
    topic: message.topic,
    orderNumber: message.orderNumber,
    message: message.message,
    receivedAt: formatDateTime(message.createdAt),
  });
  const outcome = await deliver({
    idempotencyKey: `contact:${message.id}`,
    template: "contact-notification",
    to: adminEmail,
    ...email,
    replyTo: message.email,
  });
  return `Contact notification ${outcome.status} to ${outcome.to}`;
}

export const NOTIFICATION_HANDLERS: OutboxHandlers = {
  "order.paid": onOrderPaid,
  "payment.failed": onPaymentFailed,
  "shipment.created": onShipmentCreated,
  "shipment.tracking_updated": (event) => sendShippingEmail(event, true),
  "shipment.shipped": (event) => sendShippingEmail(event, false),
  "shipment.delivered": onDelivered,
  "order.cancelled": onOrderCancelled,
  "refund.succeeded": onRefund,
  "review.invitation": onReviewInvitation,
  "contact.submitted": onContactSubmitted,
};

export function hasNotificationHandler(type: string) {
  return type in NOTIFICATION_HANDLERS;
}

// -----------------------------------------------------------------------------
// Delivery entry points
// -----------------------------------------------------------------------------

/**
 * Delivers due notifications right away (after a change commits), scoped to
 * one order or aggregate when given. Never throws: anything that fails stays
 * queued and the cron job retries it.
 */
export async function dispatchNotificationsNow(
  scope: { orderId?: string; aggregateId?: string; ids?: string[] } = {},
) {
  try {
    return await processOutbox({ handlers: NOTIFICATION_HANDLERS, limit: 20, ...scope });
  } catch (error) {
    logger.error("[notifications] dispatch failed; the cron job will retry", error);
    return null;
  }
}

/** The cron job's pass over everything due. */
export function processDueNotifications() {
  return processOutbox({ handlers: NOTIFICATION_HANDLERS, limit: 50 });
}

/** Admin "Retry": requeue a failed notification and try it now. */
export async function retryNotification(eventId: string) {
  const event = await prisma.outboxEvent.findUnique({ where: { id: eventId } });
  if (!event) return { ok: false as const, reason: "Notification not found" };
  if (event.status === "PROCESSED") return { ok: false as const, reason: "Already sent" };
  if (event.status === "PROCESSING") return { ok: false as const, reason: "Being sent right now" };
  await requeueOutboxEvent(eventId);
  await dispatchNotificationsNow({ ids: [eventId] });
  const after = await prisma.outboxEvent.findUniqueOrThrow({
    where: { id: eventId },
    select: { status: true, lastError: true, result: true },
  });
  return { ok: true as const, ...after };
}

/** Sends the order confirmation design with sample data to check the setup. */
export async function sendTestEmail(to: string) {
  const preview = await renderPreview("order-confirmation");
  const result = await sendEmail({
    idempotencyKey: `test:${to}:${Date.now()}`,
    template: "test",
    to,
    subject: `[Test] ${preview.subject}`,
    html: preview.html,
    text: preview.text,
  });
  return result;
}

export type EmailHealth = {
  configured: boolean;
  from: string | null;
  fromDomain: string | null;
  domain:
    | { state: "verified" | "pending" | "failed" | "not_found"; detail: string }
    | { state: "unknown"; detail: string };
  adminRecipient: string | null;
  testRecipient: string | null;
  webhookConfigured: boolean;
};

function senderDomain(from: string | undefined) {
  const address = from?.match(/<([^>]+)>/)?.[1] ?? from;
  return address?.split("@")[1]?.toLowerCase() ?? null;
}

/** Checks Resend: is the sender's domain verified (SPF/DKIM) for sending? */
export async function getEmailHealth(): Promise<EmailHealth> {
  const fromDomain = senderDomain(env.EMAIL_FROM);
  const base = {
    configured: isEmailConfigured(),
    from: env.EMAIL_FROM ?? null,
    fromDomain,
    adminRecipient: await getAdminNotificationEmail(),
    testRecipient: env.EMAIL_TEST_RECIPIENT ?? null,
    webhookConfigured: Boolean(env.RESEND_WEBHOOK_SECRET),
  };
  const client = resendClient();
  if (!client || !fromDomain) {
    return { ...base, domain: { state: "unknown", detail: "Set RESEND_API_KEY and EMAIL_FROM." } };
  }
  if (fromDomain === "resend.dev") {
    return {
      ...base,
      domain: {
        state: "pending",
        detail:
          "resend.dev is Resend's test sender: it only delivers to your own Resend account address.",
      },
    };
  }
  try {
    const { data, error } = await client.domains.list();
    if (error) {
      return {
        ...base,
        domain: {
          state: "unknown",
          detail:
            error.name === "restricted_api_key"
              ? "This API key can only send. Check the domain in Resend → Domains (or use a full-access key here)."
              : error.message,
        },
      };
    }
    const domain = data?.data.find((entry) => entry.name.toLowerCase() === fromDomain);
    if (!domain) {
      return {
        ...base,
        domain: { state: "not_found", detail: `${fromDomain} isn't added in Resend → Domains.` },
      };
    }
    const state =
      domain.status === "verified" ? "verified" : domain.status === "failed" ? "failed" : "pending";
    return {
      ...base,
      domain: {
        state,
        detail:
          state === "verified"
            ? `${fromDomain} is verified (region ${domain.region}).`
            : `${fromDomain} is ${domain.status.replace(/_/g, " ")}: add the DNS records shown in Resend → Domains.`,
      },
    };
  } catch (error) {
    return {
      ...base,
      domain: {
        state: "unknown",
        detail: error instanceof Error ? error.message : "Couldn't reach Resend",
      },
    };
  }
}
