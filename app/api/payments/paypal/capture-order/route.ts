import { connection } from "next/server";

import { findOwnedOrder, isSameOrigin } from "@/lib/checkout/ownership";
import { errorResponse, json, readJson } from "@/lib/checkout/paypal-route-helpers";
import { dispatchNotificationsNow } from "@/lib/services/notifications";
import { capturePayPalPayment } from "@/lib/services/payments";

const PAYPAL_ORDER_ID = /^[A-Z0-9-]{8,64}$/i;

/**
 * Captures an approved PayPal payment on the server. The PayPal order is
 * verified against the VVRUE order (identity, amount, currency) first, and the
 * order is only marked paid from PayPal's own capture result. Safe to call
 * twice: a repeated capture resolves to the same payment.
 */
export async function POST(request: Request) {
  await connection();
  if (!isSameOrigin(request)) return json({ error: "Cross-site request blocked" }, 403);
  const body = await readJson(request);
  const paypalOrderId = body?.orderId;
  if (typeof paypalOrderId !== "string" || !PAYPAL_ORDER_ID.test(paypalOrderId)) {
    return json({ error: "Invalid PayPal payment." }, 422);
  }
  const order = await findOwnedOrder(body?.orderToken);
  if (!order) {
    return json({ error: "We couldn't find your checkout. Start again from your bag." }, 404);
  }
  try {
    const outcome = await capturePayPalPayment(order.id, paypalOrderId);
    // The capture is the verified payment: deliver its confirmation emails now.
    await dispatchNotificationsNow({ orderId: order.id });
    if (outcome.state === "retry") {
      return json(
        { retry: true, error: "PayPal declined that funding source. Choose another one." },
        409,
      );
    }
    if (outcome.state === "paid" || outcome.state === "processing") {
      return json({
        status: outcome.state === "paid" ? "COMPLETED" : "PENDING",
        redirectTo: `/orders/${order.publicToken}`,
      });
    }
    return json(
      { error: outcome.message ?? "PayPal couldn't complete the payment. Try another method." },
      402,
    );
  } catch (error) {
    return errorResponse(error, "We couldn't confirm your PayPal payment.");
  }
}
