import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient, TransactionClient } from "@/lib/db/types";
import { CANCELLABLE_FULFILLMENT, OPEN_SHIPMENT_STATUSES } from "@/lib/format/order-status";
import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  ActorType,
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
} from "@/lib/generated/prisma/enums";
import { releaseDiscountUsage } from "@/lib/services/discounts";
import { DomainError } from "@/lib/services/errors";
import {
  consumeOrderReservations,
  releaseOrderReservations,
  restockOrderItems,
  sellWithoutReservation,
} from "@/lib/services/inventory";
import { REVERSAL_REASON } from "@/lib/format/payment-state";
import { enqueueOutboxEvent, OUTBOX_EVENT } from "@/lib/services/outbox";

export type Actor = { actorType: ActorType; adminUserId?: string };

/** Row lock that serialises concurrent changes to one order (webhook + redirect, admin + webhook…). */
export async function lockOrder(tx: TransactionClient, orderId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
  if (rows.length === 0) throw new DomainError("NOT_FOUND", "Order not found");
}

/** One OrderStatusHistory row (the order's permanent change log). */
export function history(
  kind: "ORDER" | "PAYMENT" | "FULFILLMENT" | "SHIPMENT",
  fromStatus: string | null,
  toStatus: string,
  actor: Actor,
  note?: string,
): Prisma.OrderStatusHistoryCreateWithoutOrderInput {
  return {
    kind,
    fromStatus,
    toStatus,
    note,
    actorType: actor.actorType,
    ...(actor.adminUserId ? { adminUser: { connect: { id: actor.adminUserId } } } : {}),
  };
}

/** Keeps Product.unitsSold (best-selling sort) in step with paid and cancelled orders. */
async function adjustUnitsSold(tx: TransactionClient, orderId: string, direction: 1 | -1) {
  const items = await tx.orderItem.findMany({
    where: { orderId, productId: { not: null } },
    select: { productId: true, quantity: true },
  });
  for (const item of items) {
    if (!item.productId) continue;
    const delta = item.quantity * direction;
    await tx.$executeRaw`
      UPDATE "Product" SET "unitsSold" = GREATEST("unitsSold" + ${delta}, 0), "updatedAt" = NOW()
      WHERE "id" = ${item.productId}`;
  }
}

function appendAttention(current: string | null, reason: string) {
  return current ? `${current}\n${reason}` : reason;
}

// -----------------------------------------------------------------------------
// Payments
// -----------------------------------------------------------------------------

/** Records a checkout session/order created with a provider. Idempotent per provider reference. */
export async function recordPaymentAttempt(
  input: { orderId: string; provider: PaymentProvider; providerReference: string },
  db: DbClient = prisma,
) {
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    select: { status: true, total: true, currency: true },
  });
  if (!order) throw new DomainError("NOT_FOUND", "Order not found");
  if (order.status !== "PENDING") {
    throw new DomainError("INVALID_TRANSITION", "This order can no longer be paid");
  }
  return db.payment.upsert({
    where: {
      provider_providerReference: {
        provider: input.provider,
        providerReference: input.providerReference,
      },
    },
    create: {
      orderId: input.orderId,
      provider: input.provider,
      providerReference: input.providerReference,
      amount: order.total,
      currency: order.currency,
    },
    update: {},
  });
}

export type MarkPaidInput = {
  provider: PaymentProvider;
  providerReference: string;
  providerPaymentId?: string;
  /** Amount the provider reports as captured, in minor units. */
  amount: number;
  currency: string;
  methodType?: string;
  /** Needed only if no Payment row exists yet for this reference. */
  orderId?: string;
  actor?: Actor;
};

export type MarkPaidResult = {
  orderId: string;
  alreadyProcessed: boolean;
  requiresAttention: boolean;
};

/**
 * Confirms a successful payment. Safe to call repeatedly (webhook retries,
 * success-page redirect): the first call converts reservations into sales and
 * confirms the order, later calls are no-ops. Anomalies (amount mismatch,
 * payment for a cancelled order, stock gone) are flagged for a human instead
 * of being silently accepted or rejected.
 */
export async function markOrderPaid(
  input: MarkPaidInput,
  db: typeof prisma = prisma,
): Promise<MarkPaidResult> {
  const actor = input.actor ?? { actorType: "WEBHOOK" };

  return db.$transaction(
    async (tx) => {
      let payment = await tx.payment.findUnique({
        where: {
          provider_providerReference: {
            provider: input.provider,
            providerReference: input.providerReference,
          },
        },
      });
      if (!payment) {
        if (!input.orderId) throw new DomainError("NOT_FOUND", "Payment not found");
        payment = await tx.payment.create({
          data: {
            orderId: input.orderId,
            provider: input.provider,
            providerReference: input.providerReference,
            amount: input.amount,
            currency: input.currency,
          },
        });
      }

      await lockOrder(tx, payment.orderId);
      // Re-read under the lock so concurrent callers see the winner's write.
      const current = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      if (current.status === "SUCCEEDED") {
        return { orderId: payment.orderId, alreadyProcessed: true, requiresAttention: false };
      }

      const order = await tx.order.findUniqueOrThrow({
        where: { id: payment.orderId },
        include: { items: { select: { variantId: true, quantity: true } } },
      });

      const now = new Date();
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "SUCCEEDED",
          amount: input.amount,
          currency: input.currency,
          providerPaymentId: input.providerPaymentId,
          methodType: input.methodType,
          succeededAt: now,
          failureReason: null,
        },
      });

      let attention = order.attentionReason;
      const flag = (reason: string) => {
        attention = appendAttention(attention, reason);
      };

      if (order.paymentStatus === "PAID" || order.paymentStatus === "PARTIALLY_REFUNDED") {
        flag(`Duplicate payment ${input.providerReference} received; refund it.`);
        await tx.order.update({
          where: { id: order.id },
          data: { requiresAttention: true, attentionReason: attention },
        });
        return { orderId: order.id, alreadyProcessed: false, requiresAttention: true };
      }

      if (input.amount !== order.total || input.currency !== order.currency) {
        flag(
          `Captured ${input.amount} ${input.currency} but order total is ${order.total} ${order.currency}.`,
        );
      }
      if (order.status === "CANCELLED") {
        flag("Payment received for a cancelled/expired checkout.");
      }

      const consumed = await consumeOrderReservations(tx, order.id);
      if (consumed === 0) {
        const lines = order.items
          .filter(
            (item): item is { variantId: string; quantity: number } => item.variantId !== null,
          )
          .map((item) => ({ variantId: item.variantId, quantity: item.quantity }));
        const sold = await sellWithoutReservation(tx, order.id, lines);
        if (!sold) flag("Stock was no longer available when payment arrived; refund or restock.");
      }

      const fromStatus: OrderStatus = order.status;
      const fromPayment: PaymentStatus = order.paymentStatus;
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: "CONFIRMED",
          paymentStatus: "PAID",
          // The provider whose verified payment this is (the shopper may have switched methods).
          paymentProvider: input.provider,
          paidAt: now,
          expiresAt: null,
          cancelledAt: null,
          cancelReason: null,
          requiresAttention: attention !== order.attentionReason || order.requiresAttention,
          attentionReason: attention,
          statusHistory: {
            create: [
              history(
                "PAYMENT",
                fromPayment,
                "PAID",
                actor,
                `${input.provider} ${input.providerReference}`,
              ),
              history("ORDER", fromStatus, "CONFIRMED", actor),
            ],
          },
        },
      });

      await adjustUnitsSold(tx, order.id, 1);

      // Order confirmation + store notification, delivered after commit (never
      // from the success page, and only for this verified payment).
      await enqueueOutboxEvent(tx, {
        type: OUTBOX_EVENT.ORDER_PAID,
        aggregateType: "order",
        aggregateId: order.id,
        orderId: order.id,
        dedupeKey: `${OUTBOX_EVENT.ORDER_PAID}:${order.id}`,
        payload: { orderId: order.id, provider: input.provider },
      });

      if (order.cartId) {
        await tx.cart.update({
          where: { id: order.cartId },
          data: { status: "CONVERTED", convertedAt: now },
        });
      }

      return {
        orderId: order.id,
        alreadyProcessed: false,
        requiresAttention: attention !== order.attentionReason,
      };
    },
    { timeout: 15_000 },
  );
}

/** Records a failed/declined attempt. The order stays open so the customer can retry. */
export async function markPaymentFailed(
  input: { provider: PaymentProvider; providerReference: string; reason?: string; actor?: Actor },
  db: typeof prisma = prisma,
) {
  const actor = input.actor ?? { actorType: "WEBHOOK" };
  return db.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: {
        provider_providerReference: {
          provider: input.provider,
          providerReference: input.providerReference,
        },
      },
    });
    if (!payment) throw new DomainError("NOT_FOUND", "Payment not found");
    await lockOrder(tx, payment.orderId);
    if (payment.status === "SUCCEEDED") return { orderId: payment.orderId, changed: false };

    await tx.payment.update({
      where: { id: payment.id },
      data: { status: "FAILED", failureReason: input.reason },
    });
    const order = await tx.order.findUniqueOrThrow({ where: { id: payment.orderId } });
    // The shopper was told this payment was still processing and may have left:
    // let them know it failed. Instant declines are shown on the checkout itself.
    if (order.paymentStatus === "PENDING" && order.status === "PENDING") {
      await enqueueOutboxEvent(tx, {
        type: OUTBOX_EVENT.PAYMENT_FAILED,
        aggregateType: "payment",
        aggregateId: payment.id,
        orderId: order.id,
        dedupeKey: `${OUTBOX_EVENT.PAYMENT_FAILED}:${payment.id}`,
        payload: { orderId: order.id, provider: payment.provider },
      });
    }
    if (order.paymentStatus === "UNPAID" || order.paymentStatus === "PENDING") {
      await tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: "FAILED",
          statusHistory: {
            create: history("PAYMENT", order.paymentStatus, "FAILED", actor, input.reason),
          },
        },
      });
    }
    return { orderId: order.id, changed: true };
  });
}

// -----------------------------------------------------------------------------
// Cancellation and expiry
// -----------------------------------------------------------------------------

export async function cancelOrder(
  input: {
    orderId: string;
    reason: string;
    actor: Actor;
    /** EXPIRED marks holds as timed out rather than released by a person. */
    reservationOutcome?: "RELEASED" | "EXPIRED";
  },
  db: typeof prisma = prisma,
) {
  return db.$transaction(async (tx) => {
    await lockOrder(tx, input.orderId);
    const order = await tx.order.findUniqueOrThrow({ where: { id: input.orderId } });

    if (order.status === "CANCELLED") return { orderId: order.id, changed: false };
    if (order.status === "COMPLETED") {
      throw new DomainError(
        "INVALID_TRANSITION",
        "Completed orders can't be cancelled; record a return instead",
      );
    }
    if (!(CANCELLABLE_FULFILLMENT as readonly string[]).includes(order.fulfillmentStatus)) {
      throw new DomainError(
        "INVALID_TRANSITION",
        "This order has already shipped; record a return instead",
      );
    }

    let attention = order.attentionReason;
    if (order.status === "PENDING") {
      await releaseOrderReservations(tx, order.id, input.reservationOutcome ?? "RELEASED");
      await releaseDiscountUsage(tx, order.id);
    } else {
      await restockOrderItems(tx, order.id, "CANCELLATION", input.actor.adminUserId);
      await adjustUnitsSold(tx, order.id, -1);
      if (order.amountRefunded < order.total && order.paymentStatus !== "UNPAID") {
        attention = appendAttention(attention, "Cancelled after payment; issue a refund.");
      }
    }

    // A label created but not handed over is voided with the order.
    const now = new Date();
    const openShipments = await tx.shipment.findMany({
      where: { orderId: order.id, status: { in: [...OPEN_SHIPMENT_STATUSES] } },
      select: { id: true, status: true, trackingNumber: true },
    });
    for (const shipment of openShipments) {
      await tx.shipment.update({
        where: { id: shipment.id },
        data: { status: "CANCELLED", cancelledAt: now },
      });
    }

    await tx.order.update({
      where: { id: order.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelReason: input.reason,
        expiresAt: null,
        requiresAttention: attention !== order.attentionReason || order.requiresAttention,
        attentionReason: attention,
        statusHistory: {
          create: [
            history("ORDER", order.status, "CANCELLED", input.actor, input.reason),
            ...openShipments.map((shipment) =>
              history(
                "SHIPMENT",
                shipment.status,
                "CANCELLED",
                input.actor,
                `Shipment ${shipment.trackingNumber ?? ""} voided with the order`.replace(
                  "  ",
                  " ",
                ),
              ),
            ),
          ],
        },
      },
    });
    if (order.status === "CONFIRMED") {
      await enqueueOutboxEvent(tx, {
        type: OUTBOX_EVENT.ORDER_CANCELLED,
        aggregateType: "order",
        aggregateId: order.id,
        orderId: order.id,
        dedupeKey: `${OUTBOX_EVENT.ORDER_CANCELLED}:${order.id}`,
        payload: { orderId: order.id, reason: input.reason, paymentStatus: order.paymentStatus },
      });
    }
    return { orderId: order.id, changed: true };
  });
}

/** Cancels unpaid checkouts past their hold window and frees their stock. */
export async function expireStaleOrders(now = new Date(), db: typeof prisma = prisma) {
  const stale = await db.order.findMany({
    where: { status: "PENDING", expiresAt: { lt: now } },
    select: { id: true },
    take: 200,
  });
  let expired = 0;
  for (const { id } of stale) {
    const result = await cancelOrder(
      {
        orderId: id,
        reason: "Checkout expired",
        actor: { actorType: "SYSTEM" },
        reservationOutcome: "EXPIRED",
      },
      db,
    );
    if (result.changed) expired += 1;
  }
  return expired;
}

// -----------------------------------------------------------------------------
// Refunds
// -----------------------------------------------------------------------------

async function applySucceededRefund(
  tx: TransactionClient,
  refund: { id: string; orderId: string; paymentId: string; amount: number },
  actor: Actor,
) {
  await tx.payment.update({
    where: { id: refund.paymentId },
    data: { amountRefunded: { increment: refund.amount } },
  });
  const order = await tx.order.findUniqueOrThrow({ where: { id: refund.orderId } });
  const amountRefunded = order.amountRefunded + refund.amount;
  const paymentStatus: PaymentStatus =
    amountRefunded >= order.total ? "REFUNDED" : "PARTIALLY_REFUNDED";
  await tx.order.update({
    where: { id: order.id },
    data: {
      amountRefunded,
      paymentStatus,
      statusHistory: {
        create: history(
          "PAYMENT",
          order.paymentStatus,
          paymentStatus,
          actor,
          `Refunded ${refund.amount}`,
        ),
      },
    },
  });
  const updated = await tx.refund.update({
    where: { id: refund.id },
    data: { status: "SUCCEEDED", processedAt: new Date() },
  });
  // Refund confirmation for the customer; reversals (chargebacks) aren't refunds we issued.
  if (updated.reason !== REVERSAL_REASON) {
    await enqueueOutboxEvent(tx, {
      type: OUTBOX_EVENT.REFUND_SUCCEEDED,
      aggregateType: "refund",
      aggregateId: refund.id,
      orderId: refund.orderId,
      dedupeKey: `${OUTBOX_EVENT.REFUND_SUCCEEDED}:${refund.id}`,
      payload: { orderId: refund.orderId, amount: refund.amount },
    });
  }
}

/**
 * Records a refund against a successful payment. Never exceeds what is
 * still refundable (including pending refunds). Idempotent per providerRefundId.
 */
export async function recordRefund(
  input: {
    orderId: string;
    amount: number;
    reason?: string;
    paymentId?: string;
    providerRefundId?: string;
    status?: "PENDING" | "SUCCEEDED";
    actor: Actor;
  },
  db: typeof prisma = prisma,
) {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new DomainError("VALIDATION", "Refund amount must be a positive amount in minor units");
  }

  return db.$transaction(async (tx) => {
    await lockOrder(tx, input.orderId);
    if (input.providerRefundId) {
      const existing = await tx.refund.findUnique({
        where: { providerRefundId: input.providerRefundId },
      });
      if (existing) return existing;
    }

    const payment = await tx.payment.findFirst({
      where: {
        orderId: input.orderId,
        status: "SUCCEEDED",
        ...(input.paymentId ? { id: input.paymentId } : {}),
      },
      orderBy: { succeededAt: "desc" },
      include: { refunds: { where: { status: "PENDING" }, select: { amount: true } } },
    });
    if (!payment) throw new DomainError("VALIDATION", "There is no successful payment to refund");

    const pending = payment.refunds.reduce((sum, refund) => sum + refund.amount, 0);
    const refundable = payment.amount - payment.amountRefunded - pending;
    if (input.amount > refundable) {
      throw new DomainError("VALIDATION", "Refund exceeds the refundable amount", { refundable });
    }

    const refund = await tx.refund.create({
      data: {
        orderId: input.orderId,
        paymentId: payment.id,
        amount: input.amount,
        currency: payment.currency,
        reason: input.reason,
        providerRefundId: input.providerRefundId,
        adminUserId: input.actor.adminUserId,
        status: "PENDING",
      },
    });
    if ((input.status ?? "SUCCEEDED") === "SUCCEEDED") {
      await applySucceededRefund(tx, refund, input.actor);
    }
    return tx.refund.findUniqueOrThrow({ where: { id: refund.id } });
  });
}

/** Completes a refund that the provider confirmed asynchronously (webhook). */
export async function markRefundSucceeded(providerRefundId: string, db: typeof prisma = prisma) {
  return db.$transaction(async (tx) => {
    const refund = await tx.refund.findUnique({ where: { providerRefundId } });
    if (!refund) throw new DomainError("NOT_FOUND", "Refund not found");
    await lockOrder(tx, refund.orderId);
    const current = await tx.refund.findUniqueOrThrow({ where: { id: refund.id } });
    if (current.status !== "PENDING") return { changed: false };
    await applySucceededRefund(tx, current, { actorType: "WEBHOOK" });
    return { changed: true };
  });
}

export async function markRefundFailed(providerRefundId: string, db: DbClient = prisma) {
  const { count } = await db.refund.updateMany({
    where: { providerRefundId, status: "PENDING" },
    data: { status: "FAILED", processedAt: new Date() },
  });
  return { changed: count > 0 };
}

// -----------------------------------------------------------------------------
// Queries
// -----------------------------------------------------------------------------

/** Customer-facing view for guest order links. Excludes internal fields. */
export async function getOrderByPublicToken(publicToken: string, db: DbClient = prisma) {
  if (publicToken.length < 16) return null;
  return db.order.findUnique({
    where: { publicToken },
    select: {
      orderNumber: true,
      email: true,
      status: true,
      paymentStatus: true,
      fulfillmentStatus: true,
      currency: true,
      subtotal: true,
      discountTotal: true,
      shippingTotal: true,
      taxTotal: true,
      total: true,
      amountRefunded: true,
      discountCode: true,
      shippingMethodName: true,
      taxRateBps: true,
      phone: true,
      paymentProvider: true,
      placedAt: true,
      paidAt: true,
      expiresAt: true,
      cancelledAt: true,
      cancelReason: true,
      items: {
        select: {
          id: true,
          productName: true,
          productSlug: true,
          variantTitle: true,
          imageUrl: true,
          unitPrice: true,
          quantity: true,
          lineTotal: true,
          discountTotal: true,
        },
      },
      addresses: {
        select: {
          type: true,
          firstName: true,
          lastName: true,
          company: true,
          line1: true,
          line2: true,
          city: true,
          region: true,
          postalCode: true,
          country: true,
        },
      },
      shipments: {
        // A voided label never reached the customer.
        where: { status: { not: "CANCELLED" } },
        orderBy: { createdAt: "asc" },
        select: {
          status: true,
          carrier: true,
          trackingNumber: true,
          trackingUrl: true,
          shippedAt: true,
          deliveredAt: true,
        },
      },
    },
  });
}
