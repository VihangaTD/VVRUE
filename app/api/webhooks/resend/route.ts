import { connection } from "next/server";

import { resendClient } from "@/lib/email/send";
import { env } from "@/lib/env";
import { applyResendEvent } from "@/lib/services/email-events";
import { runWebhook } from "@/lib/services/webhook-runner";

/**
 * Resend webhook: delivery status for sent emails (delivered, bounced,
 * complained, failed). Verified with RESEND_WEBHOOK_SECRET (Svix signature)
 * before use; each event is processed once.
 */
export async function POST(request: Request) {
  await connection();
  const client = resendClient();
  if (!client || !env.RESEND_WEBHOOK_SECRET) {
    return Response.json({ error: "Resend webhooks are not configured" }, { status: 503 });
  }
  const payload = await request.text();
  const id = request.headers.get("svix-id") ?? "";
  let event;
  try {
    event = client.webhooks.verify({
      payload,
      headers: {
        id,
        timestamp: request.headers.get("svix-timestamp") ?? "",
        signature: request.headers.get("svix-signature") ?? "",
      },
      webhookSecret: env.RESEND_WEBHOOK_SECRET,
    });
  } catch {
    return Response.json({ error: "Invalid signature" }, { status: 400 });
  }
  return runWebhook(
    { provider: "RESEND", eventId: id, eventType: event.type, payload: event },
    () => applyResendEvent(event),
  );
}
