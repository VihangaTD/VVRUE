import { connection } from "next/server";

import { constructStripeEvent, isStripeConfigured } from "@/lib/payments/stripe";
import { handleStripeEvent } from "@/lib/services/payments";
import { runWebhook } from "@/lib/services/webhook-runner";

/**
 * Stripe webhook. The raw body is verified against STRIPE_WEBHOOK_SECRET
 * before anything is read from it; unsigned or tampered requests get 400.
 * Subscribe to: checkout.session.completed, checkout.session.async_payment_succeeded,
 * checkout.session.async_payment_failed, checkout.session.expired,
 * payment_intent.payment_failed, refund.created, refund.updated.
 */
export async function POST(request: Request) {
  await connection();
  if (!isStripeConfigured()) {
    return Response.json({ error: "Stripe is not configured" }, { status: 503 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) return Response.json({ error: "Missing signature" }, { status: 400 });

  const body = await request.text();
  let event;
  try {
    event = constructStripeEvent(body, signature);
  } catch {
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }
  return runWebhook(
    { provider: "STRIPE", eventId: event.id, eventType: event.type, payload: event },
    () => handleStripeEvent(event),
  );
}
