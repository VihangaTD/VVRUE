import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { TransactionClient } from "@/lib/db/types";
import { findCarrier, isSafeTrackingUrl, trackingUrlFor } from "@/lib/fulfillment/carriers";
import {
  canTransitionFulfillmentStatus,
  FULFILLMENT_STATUS_META,
  formatOrderNumber,
  OPEN_SHIPMENT_STATUSES,
} from "@/lib/format/order-status";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { FulfillmentStatus } from "@/lib/generated/prisma/enums";
import { DomainError } from "@/lib/services/errors";
import { restockOrderItems } from "@/lib/services/inventory";
import { history, lockOrder, type Actor } from "@/lib/services/orders";
import { enqueueOutboxEvent, OUTBOX_EVENT } from "@/lib/services/outbox";
import { getSetting } from "@/lib/services/settings";

/**
 * The fulfillment workflow for paid orders:
 *
 *   UNFULFILLED → PROCESSING → PACKED → (shipment created) → SHIPPED → DELIVERED
 *                                                           SHIPPED/DELIVERED → RETURNED
 *
 * Fulfillment is its own status, separate from payment: nothing here reads
 * or writes `paymentStatus` beyond requiring a verified payment first.
 * Every step locks the order row, validates the transition, records history,
 * and is a no-op when repeated (double clicks and retries can't duplicate it).
 * Customer notifications are written to the outbox in the same transaction.
 */

export type FulfillmentResult = { changed: boolean; fulfillmentStatus: FulfillmentStatus };

type LockedOrder = Prisma.OrderGetPayload<{ include: { shipments: true } }>;

async function loadLocked(tx: TransactionClient, orderId: string): Promise<LockedOrder> {
  await lockOrder(tx, orderId);
  return tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { shipments: { orderBy: { createdAt: "desc" } } },
  });
}

function assertPaidAndOpen(order: LockedOrder, allowCompleted = false) {
  if (order.status === "CANCELLED") {
    throw new DomainError("INVALID_TRANSITION", "This order was cancelled");
  }
  const paid = order.paymentStatus === "PAID" || order.paymentStatus === "PARTIALLY_REFUNDED";
  const open = order.status === "CONFIRMED" || (allowCompleted && order.status === "COMPLETED");
  if (!open || (!paid && !allowCompleted)) {
    throw new DomainError(
      "INVALID_TRANSITION",
      "Only orders with a verified payment can be fulfilled",
    );
  }
}

/** The status the admin saw must still be current (two people, two tabs). */
function assertExpected(order: LockedOrder, expected: FulfillmentStatus | undefined) {
  if (expected && expected !== order.fulfillmentStatus) {
    throw new DomainError(
      "CONFLICT",
      `This order is now ${FULFILLMENT_STATUS_META[order.fulfillmentStatus].label.toLowerCase()}. Reload to see the latest.`,
    );
  }
}

function assertTransition(from: FulfillmentStatus, to: FulfillmentStatus) {
  if (!canTransitionFulfillmentStatus(from, to)) {
    throw new DomainError(
      "INVALID_TRANSITION",
      `Can't mark a ${FULFILLMENT_STATUS_META[from].label.toLowerCase()} order as ${FULFILLMENT_STATUS_META[to].label.toLowerCase()}`,
    );
  }
}

function openShipment(order: LockedOrder) {
  return (
    order.shipments.find((shipment) =>
      (OPEN_SHIPMENT_STATUSES as readonly string[]).includes(shipment.status),
    ) ?? null
  );
}

function shipmentPayload(
  order: LockedOrder,
  shipment: {
    id: string;
    carrier: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
  },
) {
  return {
    shipmentId: shipment.id,
    orderId: order.id,
    orderNumber: formatOrderNumber(order.orderNumber),
    email: order.email,
    carrier: shipment.carrier,
    trackingNumber: shipment.trackingNumber,
    trackingUrl: shipment.trackingUrl,
  };
}

/** Simple forward steps that don't involve a parcel. */
async function step(
  input: { orderId: string; actor: Actor; expected?: FulfillmentStatus; note?: string },
  to: "PROCESSING" | "PACKED",
): Promise<FulfillmentResult> {
  return prisma.$transaction(async (tx) => {
    const order = await loadLocked(tx, input.orderId);
    if (order.fulfillmentStatus === to) return { changed: false, fulfillmentStatus: to };
    assertPaidAndOpen(order);
    assertExpected(order, input.expected);
    assertTransition(order.fulfillmentStatus, to);
    await tx.order.update({
      where: { id: order.id },
      data: {
        fulfillmentStatus: to,
        statusHistory: {
          create: history("FULFILLMENT", order.fulfillmentStatus, to, input.actor, input.note),
        },
      },
    });
    return { changed: true, fulfillmentStatus: to };
  });
}

export function markProcessing(input: {
  orderId: string;
  actor: Actor;
  expected?: FulfillmentStatus;
}) {
  return step(input, "PROCESSING");
}

export function markPacked(input: { orderId: string; actor: Actor; expected?: FulfillmentStatus }) {
  return step(input, "PACKED");
}

export type ShipmentDetails = {
  carrierCode: string;
  /** Required for the "other" carrier; ignored otherwise. */
  carrierName?: string;
  trackingNumber: string;
  /** Defaults to the carrier's tracking page. */
  trackingUrl?: string;
};

function resolveShipmentDetails(details: ShipmentDetails) {
  const carrier = findCarrier(details.carrierCode);
  if (!carrier) {
    throw new DomainError("VALIDATION", "Choose a carrier", { field: "carrierCode" });
  }
  const carrierName = carrier.code === "other" ? details.carrierName?.trim() || "" : carrier.name;
  if (!carrierName) {
    throw new DomainError("VALIDATION", "Enter the carrier's name", { field: "carrierName" });
  }
  const trackingNumber = details.trackingNumber.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 -]{2,63}$/.test(trackingNumber)) {
    throw new DomainError("VALIDATION", "Enter a valid tracking number", {
      field: "trackingNumber",
    });
  }
  const typedUrl = details.trackingUrl?.trim();
  if (typedUrl && !isSafeTrackingUrl(typedUrl)) {
    throw new DomainError("VALIDATION", "Tracking links must start with https://", {
      field: "trackingUrl",
    });
  }
  return {
    carrierCode: carrier.code,
    carrier: carrierName,
    trackingNumber,
    trackingUrl: typedUrl || trackingUrlFor(carrier.code, trackingNumber),
  };
}

/**
 * Creates the order's parcel with carrier and tracking. A valid shipment
 * enqueues the tracking notification. Only one open shipment per order.
 */
export async function createShipment(
  input: ShipmentDetails & { orderId: string; actor: Actor; note?: string },
) {
  const details = resolveShipmentDetails(input);
  return prisma.$transaction(async (tx) => {
    const order = await loadLocked(tx, input.orderId);
    assertPaidAndOpen(order);
    const existing = openShipment(order);
    if (existing) {
      throw new DomainError(
        "CONFLICT",
        existing.trackingNumber === details.trackingNumber
          ? "This shipment was already created"
          : "This order already has an open shipment. Edit its tracking instead.",
      );
    }
    if (order.fulfillmentStatus !== "PACKED") {
      throw new DomainError("INVALID_TRANSITION", "Pack the order before creating its shipment");
    }

    const shipment = await tx.shipment.create({
      data: {
        orderId: order.id,
        status: "PENDING",
        ...details,
        note: input.note?.trim() || null,
        createdById: input.actor.adminUserId,
      },
    });
    await tx.order.update({
      where: { id: order.id },
      data: {
        statusHistory: {
          create: history(
            "SHIPMENT",
            null,
            "PENDING",
            input.actor,
            `Shipment created: ${details.carrier} ${details.trackingNumber}`,
          ),
        },
      },
    });
    await enqueueOutboxEvent(tx, {
      type: OUTBOX_EVENT.SHIPMENT_CREATED,
      aggregateType: "shipment",
      aggregateId: shipment.id,
      orderId: order.id,
      dedupeKey: `${OUTBOX_EVENT.SHIPMENT_CREATED}:${shipment.id}`,
      payload: shipmentPayload(order, shipment),
    });
    return shipment;
  });
}

/** Corrects carrier, tracking number, or tracking link of a shipment that hasn't arrived. */
export async function updateShipmentTracking(
  input: ShipmentDetails & { shipmentId: string; actor: Actor },
) {
  const details = resolveShipmentDetails(input);
  return prisma.$transaction(async (tx) => {
    const current = await tx.shipment.findUnique({
      where: { id: input.shipmentId },
      select: { orderId: true },
    });
    if (!current) throw new DomainError("NOT_FOUND", "Shipment not found");
    const order = await loadLocked(tx, current.orderId);
    const shipment = order.shipments.find((entry) => entry.id === input.shipmentId)!;
    if (!(OPEN_SHIPMENT_STATUSES as readonly string[]).includes(shipment.status)) {
      throw new DomainError("INVALID_TRANSITION", "Only open shipments can be edited");
    }
    const changed =
      shipment.carrierCode !== details.carrierCode ||
      shipment.carrier !== details.carrier ||
      shipment.trackingNumber !== details.trackingNumber ||
      shipment.trackingUrl !== details.trackingUrl;
    if (!changed) return { changed: false, shipment };

    const updated = await tx.shipment.update({ where: { id: shipment.id }, data: details });
    const changes = [
      shipment.carrier !== details.carrier
        ? `carrier ${shipment.carrier ?? "—"} → ${details.carrier}`
        : null,
      shipment.trackingNumber !== details.trackingNumber
        ? `tracking ${shipment.trackingNumber ?? "—"} → ${details.trackingNumber}`
        : null,
      shipment.trackingUrl !== details.trackingUrl ? "tracking link updated" : null,
    ].filter(Boolean);
    await tx.order.update({
      where: { id: order.id },
      data: {
        statusHistory: {
          create: history(
            "SHIPMENT",
            shipment.status,
            shipment.status,
            input.actor,
            `Tracking edited: ${changes.join("; ")}`,
          ),
        },
      },
    });
    if (shipment.trackingNumber !== details.trackingNumber) {
      await enqueueOutboxEvent(tx, {
        type: OUTBOX_EVENT.SHIPMENT_TRACKING_UPDATED,
        aggregateType: "shipment",
        aggregateId: shipment.id,
        orderId: order.id,
        dedupeKey: `${OUTBOX_EVENT.SHIPMENT_TRACKING_UPDATED}:${shipment.id}:${details.trackingNumber}`,
        payload: shipmentPayload(order, updated),
      });
    }
    return { changed: true, shipment: updated };
  });
}

/** Hands the packed order to the carrier: needs a shipment with tracking. */
export async function markShipped(input: {
  orderId: string;
  actor: Actor;
  expected?: FulfillmentStatus;
}): Promise<FulfillmentResult> {
  return prisma.$transaction(async (tx) => {
    const order = await loadLocked(tx, input.orderId);
    if (order.fulfillmentStatus === "SHIPPED") {
      return { changed: false, fulfillmentStatus: "SHIPPED" };
    }
    assertPaidAndOpen(order);
    assertExpected(order, input.expected);
    assertTransition(order.fulfillmentStatus, "SHIPPED");
    const shipment = openShipment(order);
    if (!shipment || shipment.status !== "PENDING" || !shipment.trackingNumber) {
      throw new DomainError(
        "INVALID_TRANSITION",
        "Create the shipment with a carrier and tracking number first",
      );
    }
    const now = new Date();
    await tx.shipment.update({
      where: { id: shipment.id },
      data: { status: "SHIPPED", shippedAt: now },
    });
    await tx.order.update({
      where: { id: order.id },
      data: {
        fulfillmentStatus: "SHIPPED",
        statusHistory: {
          create: [
            history("FULFILLMENT", order.fulfillmentStatus, "SHIPPED", input.actor),
            history(
              "SHIPMENT",
              "PENDING",
              "SHIPPED",
              input.actor,
              `${shipment.carrier} ${shipment.trackingNumber}`,
            ),
          ],
        },
      },
    });
    await enqueueOutboxEvent(tx, {
      type: OUTBOX_EVENT.SHIPMENT_SHIPPED,
      aggregateType: "shipment",
      aggregateId: shipment.id,
      orderId: order.id,
      dedupeKey: `${OUTBOX_EVENT.SHIPMENT_SHIPPED}:${shipment.id}`,
      payload: shipmentPayload(order, shipment),
    });
    return { changed: true, fulfillmentStatus: "SHIPPED" };
  });
}

/** Delivered: closes the order (COMPLETED). */
export async function markDelivered(input: {
  orderId: string;
  actor: Actor;
  expected?: FulfillmentStatus;
}): Promise<FulfillmentResult> {
  return prisma.$transaction(async (tx) => {
    const order = await loadLocked(tx, input.orderId);
    if (order.fulfillmentStatus === "DELIVERED") {
      return { changed: false, fulfillmentStatus: "DELIVERED" };
    }
    // Delivery is a fact about the parcel; a refund since shipping doesn't block recording it.
    assertPaidAndOpen(order, true);
    assertExpected(order, input.expected);
    assertTransition(order.fulfillmentStatus, "DELIVERED");
    const now = new Date();
    const shipment = openShipment(order);
    const entries = [history("FULFILLMENT", order.fulfillmentStatus, "DELIVERED", input.actor)];
    if (shipment) {
      await tx.shipment.update({
        where: { id: shipment.id },
        data: { status: "DELIVERED", deliveredAt: now },
      });
      entries.push(history("SHIPMENT", shipment.status, "DELIVERED", input.actor));
    }
    if (order.status !== "COMPLETED") {
      entries.push(history("ORDER", order.status, "COMPLETED", input.actor));
    }
    await tx.order.update({
      where: { id: order.id },
      data: {
        fulfillmentStatus: "DELIVERED",
        status: "COMPLETED",
        completedAt: order.completedAt ?? now,
        statusHistory: { create: entries },
      },
    });
    // Delivery confirmation now; review invitation after the configured delay.
    await enqueueOutboxEvent(tx, {
      type: OUTBOX_EVENT.SHIPMENT_DELIVERED,
      aggregateType: shipment ? "shipment" : "order",
      aggregateId: shipment?.id ?? order.id,
      orderId: order.id,
      dedupeKey: `${OUTBOX_EVENT.SHIPMENT_DELIVERED}:${shipment?.id ?? order.id}`,
      payload: shipment
        ? shipmentPayload(order, shipment)
        : {
            orderId: order.id,
            orderNumber: formatOrderNumber(order.orderNumber),
            email: order.email,
          },
    });
    const reviews = await getSetting("reviews", tx);
    if (reviews.acceptReviews && reviews.sendInvitations) {
      await enqueueOutboxEvent(tx, {
        type: OUTBOX_EVENT.REVIEW_INVITATION,
        aggregateType: "order",
        aggregateId: order.id,
        orderId: order.id,
        dedupeKey: `${OUTBOX_EVENT.REVIEW_INVITATION}:${order.id}`,
        payload: { orderId: order.id, delayDays: reviews.invitationDelayDays },
        availableAt: new Date(now.getTime() + reviews.invitationDelayDays * 24 * 60 * 60_000),
      });
    }
    return { changed: true, fulfillmentStatus: "DELIVERED" };
  });
}

/** The parcel came back. Optionally puts the units back into stock (once). */
export async function markReturned(input: {
  orderId: string;
  actor: Actor;
  restock: boolean;
  note?: string;
  expected?: FulfillmentStatus;
}): Promise<FulfillmentResult> {
  return prisma.$transaction(async (tx) => {
    const order = await loadLocked(tx, input.orderId);
    if (order.fulfillmentStatus === "RETURNED") {
      return { changed: false, fulfillmentStatus: "RETURNED" };
    }
    assertPaidAndOpen(order, true);
    assertExpected(order, input.expected);
    assertTransition(order.fulfillmentStatus, "RETURNED");
    const shipment = order.shipments.find((entry) =>
      ["SHIPPED", "IN_TRANSIT", "DELIVERED"].includes(entry.status),
    );
    const note = [input.note?.trim(), input.restock ? "Restocked" : "Not restocked"]
      .filter(Boolean)
      .join(" · ");
    const entries = [
      history("FULFILLMENT", order.fulfillmentStatus, "RETURNED", input.actor, note),
    ];
    if (shipment) {
      await tx.shipment.update({ where: { id: shipment.id }, data: { status: "RETURNED" } });
      entries.push(history("SHIPMENT", shipment.status, "RETURNED", input.actor));
    }
    if (input.restock) await restockOrderItems(tx, order.id, "RETURN", input.actor.adminUserId);
    await tx.order.update({
      where: { id: order.id },
      data: { fulfillmentStatus: "RETURNED", statusHistory: { create: entries } },
    });
    return { changed: true, fulfillmentStatus: "RETURNED" };
  });
}

/** Appends an internal staff note (never shown to the customer). */
export async function addOrderNote(input: { orderId: string; body: string; adminUserId: string }) {
  const body = input.body.trim();
  if (!body) throw new DomainError("VALIDATION", "Write a note first", { field: "body" });
  const exists = await prisma.order.count({ where: { id: input.orderId } });
  if (!exists) throw new DomainError("NOT_FOUND", "Order not found");
  return prisma.orderNote.create({
    data: { orderId: input.orderId, body: body.slice(0, 2000), adminUserId: input.adminUserId },
  });
}
