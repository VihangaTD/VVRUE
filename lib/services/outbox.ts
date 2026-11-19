import "server-only";

import { logger } from "@/lib/observability/logger";
import { prisma } from "@/lib/db/prisma";
import type { TransactionClient } from "@/lib/db/types";
import { Prisma } from "@/lib/generated/prisma/client";

/**
 * Transactional outbox for notification side effects.
 *
 * A state change (e.g. "shipment created") writes its OutboxEvent in the
 * same database transaction, so the event exists if and only if the change
 * committed. A worker (`processOutbox`, run by the cron job) delivers events
 * later with retries and backoff. Handlers must be idempotent: an event can
 * be delivered more than once if a worker dies mid-way. Email handlers get
 * that from EmailEvent idempotency keys.
 *
 * Handlers live in lib/services/notifications.ts (NOTIFICATION_HANDLERS);
 * this module only stores and claims events, so it has no email imports.
 */

export const OUTBOX_EVENT = {
  /** A shipment with a carrier and tracking number was created: tracking notification. */
  SHIPMENT_CREATED: "shipment.created",
  /** The tracking number of an open shipment changed. */
  SHIPMENT_TRACKING_UPDATED: "shipment.tracking_updated",
  SHIPMENT_SHIPPED: "shipment.shipped",
  SHIPMENT_DELIVERED: "shipment.delivered",
  /** A paid order was cancelled. */
  ORDER_CANCELLED: "order.cancelled",
  /** A payment was verified and the order confirmed (customer + store emails). */
  ORDER_PAID: "order.paid",
  /** A payment that was processing was then declined. */
  PAYMENT_FAILED: "payment.failed",
  /** A refund completed at the provider. */
  REFUND_SUCCEEDED: "refund.succeeded",
  /** Ask for a review; scheduled for a few days after delivery. */
  REVIEW_INVITATION: "review.invitation",
  /** A contact form message was stored. */
  CONTACT_SUBMITTED: "contact.submitted",
} as const;

export type OutboxEventType = (typeof OUTBOX_EVENT)[keyof typeof OUTBOX_EVENT];

export type OutboxEventRecord = {
  id: string;
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload: Prisma.JsonValue;
  attempts: number;
  orderId: string | null;
};

/** Returns a short note of what it did (stored on the event), e.g. "Sent to a@b.com". */
export type OutboxHandler = (event: OutboxEventRecord) => Promise<string | void>;
export type OutboxHandlers = Partial<Record<OutboxEventType, OutboxHandler>>;

/** An error a retry can't fix (e.g. invalid recipient): the event fails at once. */
function isPermanent(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "permanent" in error &&
    (error as { permanent: unknown }).permanent === true
  );
}

/** Writes an event inside the caller's transaction. A repeated dedupeKey is a no-op. */
export async function enqueueOutboxEvent(
  tx: TransactionClient,
  event: {
    type: OutboxEventType;
    aggregateType: string;
    aggregateId: string;
    dedupeKey: string;
    payload: Prisma.InputJsonValue;
    orderId?: string;
    /** Deliver no earlier than this (e.g. review invitations days after delivery). */
    availableAt?: Date;
  },
) {
  await tx.outboxEvent.createMany({ data: [event], skipDuplicates: true });
}

const MAX_ATTEMPTS = 8;
/** A PROCESSING row older than this is assumed abandoned by a crashed worker. */
const STALE_LOCK_MS = 10 * 60_000;

function backoffMs(attempts: number) {
  // 1, 2, 4, 8… minutes, capped at 6 hours.
  return Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 6 * 60 * 60_000);
}

/**
 * Claims due events for the registered handler types (SKIP LOCKED, so
 * concurrent workers never take the same row) and delivers them.
 */
export async function processOutbox(
  options: {
    handlers?: OutboxHandlers;
    limit?: number;
    now?: Date;
    /** Only events of this order / aggregate / these ids (deliver-now after a change). */
    orderId?: string;
    aggregateId?: string;
    ids?: string[];
  } = {},
) {
  const handlers = options.handlers ?? {};
  const now = options.now ?? new Date();
  const types = Object.keys(handlers);
  if (types.length === 0) return { claimed: 0, processed: 0, retried: 0, failed: 0 };

  const staleBefore = new Date(now.getTime() - STALE_LOCK_MS);
  const scope = Prisma.sql`${
    options.orderId ? Prisma.sql`AND "orderId" = ${options.orderId}` : Prisma.empty
  } ${options.aggregateId ? Prisma.sql`AND "aggregateId" = ${options.aggregateId}` : Prisma.empty} ${
    options.ids?.length ? Prisma.sql`AND "id" = ANY(${options.ids}::text[])` : Prisma.empty
  }`;
  const claimed = await prisma.$queryRaw<OutboxEventRecord[]>`
    UPDATE "OutboxEvent"
    SET "status" = 'PROCESSING', "lockedAt" = ${now}, "attempts" = "attempts" + 1, "updatedAt" = ${now}
    WHERE "id" IN (
      SELECT "id" FROM "OutboxEvent"
      WHERE "type" = ANY(${types}::text[])
        AND (
          ("status" = 'PENDING' AND "availableAt" <= ${now})
          OR ("status" = 'PROCESSING' AND "lockedAt" < ${staleBefore})
        )
        ${scope}
      ORDER BY "createdAt"
      LIMIT ${options.limit ?? 25}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "type", "aggregateType", "aggregateId", "payload", "attempts", "orderId"`;

  let processed = 0;
  let retried = 0;
  let failed = 0;
  for (const event of claimed) {
    const handler = handlers[event.type as OutboxEventType];
    try {
      if (!handler) throw new Error(`No handler for ${event.type}`);
      const result = await handler(event);
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: "PROCESSED",
          processedAt: new Date(),
          lockedAt: null,
          lastError: null,
          result: result ? result.slice(0, 500) : null,
        },
      });
      processed += 1;
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
      const giveUp = event.attempts >= MAX_ATTEMPTS || isPermanent(error);
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: giveUp
          ? { status: "FAILED", lockedAt: null, lastError: message }
          : {
              status: "PENDING",
              lockedAt: null,
              lastError: message,
              availableAt: new Date(now.getTime() + backoffMs(event.attempts)),
            },
      });
      if (giveUp) failed += 1;
      else retried += 1;
      logger.error(
        `[outbox] ${event.type} ${event.id} ${giveUp ? "failed" : "will retry"} (attempt ${event.attempts}): ${message}`,
      );
    }
  }
  return { claimed: claimed.length, processed, retried, failed };
}

/**
 * Puts a failed (or still-retrying) event back in the queue for immediate
 * delivery: the admin "Retry" button. Handlers stay idempotent, so emails that
 * already went out are not sent again.
 */
export async function requeueOutboxEvent(id: string, db: typeof prisma = prisma) {
  const { count } = await db.outboxEvent.updateMany({
    where: { id, status: { in: ["FAILED", "PENDING"] } },
    data: {
      status: "PENDING",
      attempts: 0,
      availableAt: new Date(),
      lastError: null,
      lockedAt: null,
    },
  });
  return count === 1;
}
