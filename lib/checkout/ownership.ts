import "server-only";

import { readCartToken } from "@/lib/cart/cookie";
import { prisma } from "@/lib/db/prisma";

/** Public order tokens are URL-safe random strings. */
export const ORDER_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * The order behind `publicToken`, only if this browser's bag started it.
 * Used by every payment step (Stripe actions, PayPal routes) so one shopper
 * can never start or capture a payment for someone else's order.
 */
export async function findOwnedOrder(publicToken: unknown) {
  if (typeof publicToken !== "string" || !ORDER_TOKEN_PATTERN.test(publicToken)) return null;
  const cartToken = await readCartToken();
  if (!cartToken) return null;
  const order = await prisma.order.findUnique({
    where: { publicToken },
    select: { id: true, publicToken: true, cart: { select: { token: true } } },
  });
  return order && order.cart?.token === cartToken ? order : null;
}

/** Blocks cross-site POSTs to the storefront payment endpoints (CSRF). */
export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
