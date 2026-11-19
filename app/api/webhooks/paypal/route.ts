import { connection } from "next/server";

import { logger } from "@/lib/observability/logger";
import { isPayPalConfigured, paypal } from "@/lib/payments/paypal";
import { handlePayPalEvent } from "@/lib/services/payments";
import { runWebhook } from "@/lib/services/webhook-runner";

/**
 * PayPal webhook. Each delivery is verified with PayPal's
 * verify-webhook-signature API against PAYPAL_WEBHOOK_ID before use.
 * Subscribe to: CHECKOUT.ORDER.APPROVED, PAYMENT.CAPTURE.COMPLETED,
 * PAYMENT.CAPTURE.PENDING, PAYMENT.CAPTURE.DENIED, PAYMENT.CAPTURE.DECLINED,
 * PAYMENT.CAPTURE.REFUNDED, PAYMENT.CAPTURE.REVERSED, CHECKOUT.ORDER.VOIDED.
 */
export async function POST(request: Request) {
  await connection();
  if (!isPayPalConfigured()) {
    return Response.json({ error: "PayPal is not configured" }, { status: 503 });
  }
  // Kept as received: verification sends PayPal the exact bytes it signed.
  const raw = await request.text();
  let event: { id?: unknown; event_type?: unknown; resource?: unknown };
  try {
    event = JSON.parse(raw) as typeof event;
    if (!event || typeof event !== "object") throw new Error("not an object");
  } catch {
    return Response.json({ error: "Invalid body" }, { status: 400 });
  }
  if (
    typeof event.id !== "string" ||
    typeof event.event_type !== "string" ||
    !event.resource ||
    typeof event.resource !== "object"
  ) {
    return Response.json({ error: "Invalid event" }, { status: 400 });
  }

  let verified = false;
  try {
    verified = await paypal.verifyWebhook(request.headers, raw);
  } catch (error) {
    logger.error("[webhook] PayPal verification failed", error);
    return Response.json({ error: "Verification unavailable" }, { status: 503 });
  }
  if (!verified) return Response.json({ error: "Invalid signature" }, { status: 400 });

  const valid = {
    id: event.id,
    event_type: event.event_type,
    resource: event.resource as Record<string, unknown>,
  };
  return runWebhook(
    { provider: "PAYPAL", eventId: valid.id, eventType: valid.event_type, payload: event },
    () => handlePayPalEvent(valid),
  );
}
