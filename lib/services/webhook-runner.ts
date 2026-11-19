import "server-only";

import { logger } from "@/lib/observability/logger";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { WebhookProvider } from "@/lib/generated/prisma/enums";
import { dispatchNotificationsNow } from "@/lib/services/notifications";
import { claimWebhookEvent, completeWebhookEvent, failWebhookEvent } from "@/lib/services/webhooks";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Runs a verified webhook exactly once per provider event id. Duplicates are
 * acknowledged without reprocessing, a delivery that overlaps one still
 * running gets 409 (the provider retries), and a failure is
 * recorded and answered with 500 so the provider retries later. Notifications
 * the event produced (order confirmation, refund email…) are delivered right
 * after; if that fails they stay queued for the cron job and the webhook
 * still succeeds.
 */
export async function runWebhook(
  input: { provider: WebhookProvider; eventId: string; eventType: string; payload: unknown },
  handle: () => Promise<"PROCESSED" | "IGNORED">,
) {
  const claim = await claimWebhookEvent({
    provider: input.provider,
    eventId: input.eventId,
    eventType: input.eventType,
    payload: input.payload as Prisma.InputJsonValue,
  });
  if (!claim.claimed && claim.reason === "in_progress") {
    // Not 2xx, so the provider redelivers; a claim left by a crashed run goes
    // stale and the redelivery takes it over.
    return Response.json(
      { received: true, inProgress: true },
      { status: 409, headers: { ...NO_STORE, "Retry-After": "60" } },
    );
  }
  if (!claim.claimed) {
    return Response.json({ received: true, duplicate: true }, { headers: NO_STORE });
  }
  try {
    const status = await handle();
    await completeWebhookEvent(claim.id, status);
    if (status === "PROCESSED") await dispatchNotificationsNow();
    return Response.json({ received: true, status }, { headers: NO_STORE });
  } catch (error) {
    logger.error(`[webhook] ${input.provider} ${input.eventType} ${input.eventId} failed`, error);
    await failWebhookEvent(claim.id, error);
    return Response.json({ error: "Processing failed" }, { status: 500, headers: NO_STORE });
  }
}
