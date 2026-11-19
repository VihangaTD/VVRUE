"use server";

import { z } from "zod";

import { adminAction } from "@/lib/auth/admin-action";
import { formatPrice } from "@/lib/format/currency";
import { FULFILLMENT_STATUS_META, formatOrderNumber } from "@/lib/format/order-status";
import { prisma } from "@/lib/db/prisma";
import {
  addOrderNote,
  createShipment,
  markDelivered,
  markPacked,
  markProcessing,
  markReturned,
  markShipped,
  updateShipmentTracking,
  type FulfillmentResult,
} from "@/lib/services/fulfillment";
import { dispatchNotificationsNow } from "@/lib/services/notifications";
import { cancelOrder } from "@/lib/services/orders";
import { refundOrderPayment } from "@/lib/services/payments";
import { idSchema } from "@/lib/validations/common";
import {
  cancelOrderSchema,
  createShipmentSchema,
  fulfillmentStepSchema,
  orderNoteSchema,
  returnOrderSchema,
  updateShipmentSchema,
} from "@/lib/validations/admin-orders";

/**
 * Order management actions. Every one authorizes, validates, runs a
 * transactional service (row-locked, transition-checked, idempotent), and
 * records an audit log entry, then delivers the customer notifications the
 * change produced (an email failure never undoes the change: it stays queued
 * and can be retried). There is deliberately no action that marks an order
 * paid: payment status only changes from verified provider results.
 */

const MANAGERS = ["OWNER", "ADMIN"] as const;

async function reference(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { orderNumber: true },
  });
  return order ? formatOrderNumber(order.orderNumber) : orderId;
}

/** Shared body of the simple fulfillment steps (each export is still an adminAction). */
function stepHandler(
  run: (
    input: z.output<typeof fulfillmentStepSchema> & {
      actor: { actorType: "ADMIN"; adminUserId: string };
    },
  ) => Promise<FulfillmentResult>,
  action: string,
) {
  return async (
    input: z.output<typeof fulfillmentStepSchema>,
    { context, audit }: Parameters<Parameters<typeof adminAction>[1]>[1],
  ) => {
    const result = await run({
      ...input,
      actor: { actorType: "ADMIN", adminUserId: context.user.id },
    });
    if (result.changed) {
      await audit({
        action,
        entityType: "order",
        entityId: input.orderId,
        summary: `${await reference(input.orderId)} marked ${FULFILLMENT_STATUS_META[result.fulfillmentStatus].label.toLowerCase()}`,
        changes: { from: input.expected ?? null, to: result.fulfillmentStatus },
      });
      await dispatchNotificationsNow({ orderId: input.orderId });
    }
    return result;
  };
}

export const markProcessingAction = adminAction(
  fulfillmentStepSchema,
  stepHandler(markProcessing, "order.processing"),
);
export const markPackedAction = adminAction(
  fulfillmentStepSchema,
  stepHandler(markPacked, "order.packed"),
);
export const markShippedAction = adminAction(
  fulfillmentStepSchema,
  stepHandler(markShipped, "order.shipped"),
);
export const markDeliveredAction = adminAction(
  fulfillmentStepSchema,
  stepHandler(markDelivered, "order.delivered"),
);

export const markReturnedAction = adminAction(
  returnOrderSchema,
  async (input, { context, audit }) => {
    const result = await markReturned({
      ...input,
      actor: { actorType: "ADMIN", adminUserId: context.user.id },
    });
    if (result.changed) {
      await audit({
        action: "order.returned",
        entityType: "order",
        entityId: input.orderId,
        summary: `${await reference(input.orderId)} marked returned${input.restock ? " and restocked" : ""}`,
        changes: { restock: input.restock, note: input.note ?? null },
      });
      await dispatchNotificationsNow({ orderId: input.orderId });
    }
    return result;
  },
);

export const createShipmentAction = adminAction(
  createShipmentSchema,
  async (input, { context, audit }) => {
    const shipment = await createShipment({
      ...input,
      actor: { actorType: "ADMIN", adminUserId: context.user.id },
    });
    await audit({
      action: "order.shipment.create",
      entityType: "order",
      entityId: input.orderId,
      summary: `Shipment created for ${await reference(input.orderId)}: ${shipment.carrier} ${shipment.trackingNumber}`,
      changes: {
        shipmentId: shipment.id,
        carrier: shipment.carrier,
        trackingNumber: shipment.trackingNumber,
        trackingUrl: shipment.trackingUrl,
      },
    });
    await dispatchNotificationsNow({ orderId: input.orderId });
    return { shipmentId: shipment.id };
  },
);

export const updateShipmentAction = adminAction(
  updateShipmentSchema,
  async (input, { context, audit }) => {
    const result = await updateShipmentTracking({
      ...input,
      actor: { actorType: "ADMIN", adminUserId: context.user.id },
    });
    if (result.changed) {
      await audit({
        action: "order.shipment.update",
        entityType: "order",
        entityId: result.shipment.orderId,
        summary: `Tracking updated for ${await reference(result.shipment.orderId)}`,
        changes: {
          shipmentId: result.shipment.id,
          carrier: result.shipment.carrier,
          trackingNumber: result.shipment.trackingNumber,
          trackingUrl: result.shipment.trackingUrl,
        },
      });
      await dispatchNotificationsNow({ orderId: result.shipment.orderId });
    }
    return { changed: result.changed };
  },
);

export const cancelOrderAction = adminAction(
  cancelOrderSchema,
  async (input, { context, audit }) => {
    const actor = { actorType: "ADMIN" as const, adminUserId: context.user.id };
    const result = await cancelOrder({ orderId: input.orderId, reason: input.reason, actor });
    const label = await reference(input.orderId);
    if (result.changed) {
      await audit({
        action: "order.cancel",
        entityType: "order",
        entityId: input.orderId,
        summary: `${label} cancelled: ${input.reason}`,
        changes: { reason: input.reason, refundRequested: input.refund },
      });
    }

    // Optional: refund what's still refundable, through the provider that took the payment.
    let refund: { status: string; amount: number; error?: string } | null = null;
    if (input.refund) {
      const order = await prisma.order.findUniqueOrThrow({
        where: { id: input.orderId },
        select: {
          currency: true,
          payments: {
            where: { status: "SUCCEEDED" },
            select: {
              amount: true,
              amountRefunded: true,
              refunds: { where: { status: "PENDING" }, select: { amount: true } },
            },
          },
        },
      });
      const refundable = order.payments.reduce(
        (sum, payment) =>
          sum +
          payment.amount -
          payment.amountRefunded -
          payment.refunds.reduce((pending, entry) => pending + entry.amount, 0),
        0,
      );
      if (refundable > 0) {
        try {
          const created = await refundOrderPayment({
            orderId: input.orderId,
            amount: refundable,
            reason: `Order cancelled: ${input.reason}`.slice(0, 255),
            adminUserId: context.user.id,
          });
          refund = { status: created.status, amount: created.amount };
          await audit({
            action: "order.refund",
            entityType: "order",
            entityId: input.orderId,
            summary: `Refunded ${formatPrice(created.amount, order.currency)} on cancelling ${label}`,
            changes: { refundId: created.id, amount: created.amount, status: created.status },
          });
        } catch (error) {
          // The cancellation stands; the refund can be retried from the order.
          refund = {
            status: "FAILED",
            amount: refundable,
            error: error instanceof Error ? error.message : "The refund didn't go through.",
          };
        }
      }
    }
    await dispatchNotificationsNow({ orderId: input.orderId });
    return { changed: result.changed, refund };
  },
  { roles: MANAGERS },
);

export const addOrderNoteAction = adminAction(
  orderNoteSchema,
  async (input, { context, audit }) => {
    const note = await addOrderNote({ ...input, adminUserId: context.user.id });
    await audit({
      action: "order.note",
      entityType: "order",
      entityId: input.orderId,
      summary: `Note added to ${await reference(input.orderId)}`,
      changes: { noteId: note.id },
    });
    return { id: note.id };
  },
);

/**
 * Refunds (part of) an order through Stripe or PayPal. The amount is checked
 * on the server against what is still refundable.
 */
export const refundOrderAction = adminAction(
  z.object({
    orderId: idSchema,
    amount: z.number().int().positive("Enter an amount to refund"),
    reason: z.string().trim().max(255).optional(),
  }),
  async ({ orderId, amount, reason }, { context, audit }) => {
    const refund = await refundOrderPayment({
      orderId,
      amount,
      reason,
      adminUserId: context.user.id,
    });
    await audit({
      action: "order.refund",
      entityType: "order",
      entityId: orderId,
      summary: `Refunded ${formatPrice(refund.amount, refund.currency)} (${refund.status.toLowerCase()})`,
      changes: {
        refundId: refund.id,
        amount: refund.amount,
        status: refund.status,
        reason: reason ?? null,
      },
    });
    await dispatchNotificationsNow({ orderId });
    return { id: refund.id, status: refund.status, amount: refund.amount };
  },
  { roles: MANAGERS },
);
