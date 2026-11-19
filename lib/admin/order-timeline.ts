import {
  FULFILLMENT_STATUS_META,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
  SHIPMENT_STATUS_META,
} from "@/lib/format/order-status";

/**
 * One chronological story of an order for the admin: status changes (order,
 * payment, fulfillment, shipment), refunds, staff notes, emails, and queued
 * customer notifications. Pure: takes the loaded order, returns entries.
 */

export type TimelineEntry = {
  id: string;
  at: Date;
  kind:
    "order" | "payment" | "fulfillment" | "shipment" | "refund" | "note" | "email" | "notification";
  title: string;
  detail: string | null;
  actor: string | null;
};

type Input = {
  id: string;
  placedAt: Date;
  statusHistory: ReadonlyArray<{
    id: string;
    kind: "ORDER" | "PAYMENT" | "FULFILLMENT" | "SHIPMENT";
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    actorType: "SYSTEM" | "ADMIN" | "CUSTOMER" | "WEBHOOK";
    createdAt: Date;
    adminUser: { name: string } | null;
  }>;
  refunds: ReadonlyArray<{
    id: string;
    amount: number;
    currency: string;
    status: string;
    reason: string | null;
    createdAt: Date;
    adminUser: { name: string } | null;
  }>;
  notes: ReadonlyArray<{
    id: string;
    body: string;
    createdAt: Date;
    adminUser: { name: string } | null;
  }>;
  emailEvents: ReadonlyArray<{
    id: string;
    template: string;
    status: string;
    createdAt: Date;
    error: string | null;
  }>;
  outboxEvents: ReadonlyArray<{
    id: string;
    type: string;
    status: string;
    attempts: number;
    lastError: string | null;
    result?: string | null;
    createdAt: Date;
  }>;
};

const ACTOR_LABEL = {
  SYSTEM: "System",
  ADMIN: "Staff",
  CUSTOMER: "Customer",
  WEBHOOK: "Payment provider",
} as const;

const KIND = {
  ORDER: { kind: "order", label: "Order", meta: ORDER_STATUS_META },
  PAYMENT: { kind: "payment", label: "Payment", meta: PAYMENT_STATUS_META },
  FULFILLMENT: { kind: "fulfillment", label: "Fulfillment", meta: FULFILLMENT_STATUS_META },
  SHIPMENT: { kind: "shipment", label: "Shipment", meta: SHIPMENT_STATUS_META },
} as const;

function statusLabel(meta: Record<string, { label: string }>, value: string) {
  return meta[value]?.label ?? value.toLowerCase();
}

export const NOTIFICATION_LABEL: Record<string, string> = {
  "order.paid": "Order confirmation notifications",
  "payment.failed": "Payment-failed notification",
  "shipment.created": "Tracking notification",
  "shipment.tracking_updated": "Updated-tracking notification",
  "shipment.shipped": "Shipping notification",
  "shipment.delivered": "Delivery notification",
  "order.cancelled": "Cancellation notification",
  "refund.succeeded": "Refund notification",
  "review.invitation": "Review invitation",
  "contact.submitted": "Contact form notification",
};

export const EMAIL_LABEL: Record<string, string> = {
  "order-confirmation": "Order confirmation email",
  "admin-new-order": "New-order email to the store",
  "shipping-confirmation": "Shipping confirmation email",
  "delivery-confirmation": "Delivery confirmation email",
  "payment-failed": "Payment failed email",
  refund: "Refund email",
  "review-invitation": "Review invitation email",
  "order-cancelled": "Cancellation email",
  "contact-notification": "Contact notification email",
  "newsletter-confirm": "Newsletter confirmation email",
  test: "Test email",
};

export function buildOrderTimeline(
  order: Input,
  options: {
    formatMoney: (amount: number, currency: string) => string;
    hasHandler: (type: string) => boolean;
  },
): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    {
      id: `placed-${order.id}`,
      at: order.placedAt,
      kind: "order",
      title: "Order placed",
      detail: null,
      actor: "Customer",
    },
  ];

  for (const change of order.statusHistory) {
    const kind = KIND[change.kind];
    const to = statusLabel(kind.meta, change.toStatus);
    const title =
      change.fromStatus === null
        ? `${kind.label}: ${to}`
        : change.fromStatus === change.toStatus
          ? `${kind.label} updated`
          : `${kind.label}: ${statusLabel(kind.meta, change.fromStatus)} → ${to}`;
    entries.push({
      id: change.id,
      at: change.createdAt,
      kind: kind.kind,
      title,
      detail: change.note,
      actor: change.adminUser?.name ?? ACTOR_LABEL[change.actorType],
    });
  }

  for (const refund of order.refunds) {
    entries.push({
      id: refund.id,
      at: refund.createdAt,
      kind: "refund",
      title: `Refund ${options.formatMoney(refund.amount, refund.currency)} (${refund.status.toLowerCase()})`,
      detail: refund.reason,
      actor: refund.adminUser?.name ?? null,
    });
  }

  for (const note of order.notes) {
    entries.push({
      id: note.id,
      at: note.createdAt,
      kind: "note",
      title: "Internal note",
      detail: note.body,
      actor: note.adminUser?.name ?? null,
    });
  }

  for (const email of order.emailEvents) {
    entries.push({
      id: email.id,
      at: email.createdAt,
      kind: "email",
      title: `${EMAIL_LABEL[email.template] ?? email.template}: ${email.status.toLowerCase()}`,
      detail: email.error,
      actor: null,
    });
  }

  for (const event of order.outboxEvents) {
    const label = NOTIFICATION_LABEL[event.type] ?? event.type;
    const state =
      event.status === "PROCESSED"
        ? "done"
        : event.status === "FAILED"
          ? `failed after ${event.attempts} attempt${event.attempts === 1 ? "" : "s"}`
          : options.hasHandler(event.type)
            ? event.attempts > 0
              ? `retrying (attempt ${event.attempts})`
              : "queued"
            : "queued (no delivery handler)";
    entries.push({
      id: event.id,
      at: event.createdAt,
      kind: "notification",
      title: `${label}: ${state}`,
      detail: event.lastError ?? event.result ?? null,
      actor: null,
    });
  }

  return entries.sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id));
}
