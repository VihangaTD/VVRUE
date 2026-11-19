import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { WebhookProvider } from "@/lib/generated/prisma/enums";
import { isUniqueConstraintError } from "@/lib/services/errors";

export type ClaimedWebhook =
  | { claimed: true; eventId: string; id: string; attempts: number }
  | { claimed: false; reason: "duplicate" | "in_progress"; id: string };

/**
 * A PROCESSING claim older than this belongs to a function that died (timeout,
 * crash, lost connection) without recording the outcome; a redelivery may take
 * it over. Well above any function's maxDuration.
 */
export const STALE_WEBHOOK_CLAIM_MS = 10 * 60_000;

/**
 * Logs a verified webhook and claims it for processing. Returns
 * `claimed: false` for events already processed (`duplicate`, acknowledged
 * with 200) or being processed by a concurrent delivery (`in_progress`,
 * answered with 409 so the provider retries later). Failed events, and
 * claims that went stale, can be claimed again on redelivery.
 */
export async function claimWebhookEvent(
  input: {
    provider: WebhookProvider;
    eventId: string;
    eventType: string;
    payload: Prisma.InputJsonValue;
  },
  db: DbClient = prisma,
): Promise<ClaimedWebhook> {
  let event;
  try {
    event = await db.webhookEvent.create({
      data: { ...input, status: "RECEIVED" },
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    event = await db.webhookEvent.findUniqueOrThrow({
      where: { provider_eventId: { provider: input.provider, eventId: input.eventId } },
    });
  }

  const now = new Date();
  const staleBefore = new Date(now.getTime() - STALE_WEBHOOK_CLAIM_MS);
  const { count } = await db.webhookEvent.updateMany({
    where: {
      id: event.id,
      OR: [
        { status: { in: ["RECEIVED", "FAILED"] } },
        { status: "PROCESSING", OR: [{ lockedAt: null }, { lockedAt: { lt: staleBefore } }] },
      ],
    },
    data: { status: "PROCESSING", attempts: { increment: 1 }, lastError: null, lockedAt: now },
  });
  // Re-read: a concurrent delivery may have claimed (or finished) it meanwhile.
  const current = await db.webhookEvent.findUniqueOrThrow({
    where: { id: event.id },
    select: { status: true, attempts: true },
  });
  if (count === 0) {
    return {
      claimed: false,
      reason: current.status === "PROCESSING" ? "in_progress" : "duplicate",
      id: event.id,
    };
  }
  return { claimed: true, eventId: input.eventId, id: event.id, attempts: current.attempts };
}

export async function completeWebhookEvent(
  id: string,
  status: "PROCESSED" | "IGNORED" = "PROCESSED",
  db: DbClient = prisma,
) {
  return db.webhookEvent.update({
    where: { id },
    data: { status, processedAt: new Date(), lockedAt: null },
  });
}

export async function failWebhookEvent(id: string, error: unknown, db: DbClient = prisma) {
  const message = error instanceof Error ? error.message : String(error);
  return db.webhookEvent.update({
    where: { id },
    data: { status: "FAILED", lastError: message.slice(0, 2000), lockedAt: null },
  });
}
