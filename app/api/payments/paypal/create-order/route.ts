import { connection } from "next/server";

import { findOwnedOrder, isSameOrigin } from "@/lib/checkout/ownership";
import { errorResponse, json, readJson } from "@/lib/checkout/paypal-route-helpers";
import { startPayPalPayment } from "@/lib/services/payments";

/**
 * Creates the PayPal order for the shopper's pending VVRUE order, with amounts
 * from the database (the body only says *which* order). Returns the PayPal
 * order id for the SDK's createOrder callback.
 */
export async function POST(request: Request) {
  await connection();
  if (!isSameOrigin(request)) return json({ error: "Cross-site request blocked" }, 403);
  const body = await readJson(request);
  const order = await findOwnedOrder(body?.orderToken);
  if (!order) {
    return json({ error: "We couldn't find your checkout. Start again from your bag." }, 404);
  }
  try {
    const { paypalOrderId } = await startPayPalPayment(order.id);
    return json({ orderId: paypalOrderId });
  } catch (error) {
    return errorResponse(error, "PayPal couldn't start. Please try again.");
  }
}
