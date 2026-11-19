import "server-only";

import { afterResponse } from "@/lib/observability/after-response";
import { logger } from "@/lib/observability/logger";
import { prisma } from "@/lib/db/prisma";
import { abandonExpiredCarts } from "@/lib/services/cart";
import { expireCartReservations } from "@/lib/services/inventory";
import { expireStaleOrders } from "@/lib/services/orders";
import { closeStalePaymentSessions } from "@/lib/services/payments";

/**
 * Releases everything an abandoned checkout was holding:
 *  1. PENDING orders past `expiresAt` (checkout.reservationMinutes after they
 *     were placed) are cancelled; their stock holds are marked EXPIRED and
 *     `reservedStock` is decremented; claimed discount uses are returned.
 *  2. Cart-level holds past their expiry are released the same way.
 *  3. Carts idle past `checkout.cartTtlDays` are marked ABANDONED.
 *  4. Payment sessions of ended checkouts are closed with the provider.
 * Safe to run concurrently and repeatedly: each step only touches rows that
 * are still active, inside transactions.
 */
export async function releaseExpiredCheckouts(
  now = new Date(),
  db = prisma,
  { closeSessions = true }: { closeSessions?: boolean } = {},
) {
  const orders = await expireStaleOrders(now, db);
  const cartHolds = await expireCartReservations(now, db);
  const carts = await abandonExpiredCarts(now, db);
  // Ended checkouts can't be paid afterwards: close their Stripe sessions.
  const sessions = closeSessions ? await closeEndedPaymentSessions() : 0;
  return { orders, cartHolds, carts, sessions };
}

function closeEndedPaymentSessions() {
  return closeStalePaymentSessions().catch((error: unknown) => {
    logger.error("[checkout] closing stale payment sessions failed", error);
    return 0;
  });
}

const SWEEP_INTERVAL_MS = 60_000;
let lastSweep = 0;
let running: Promise<unknown> | null = null;

/**
 * Opportunistic release on checkout traffic, at most once a minute per server
 * instance. The scheduled job (/api/cron/release-expired) remains the primary
 * mechanism; this keeps stock flowing if the job is late or not configured.
 * Never throws: a failed sweep must not block a shopper.
 */
export async function sweepExpiredCheckouts(now = new Date()) {
  if (running || now.getTime() - lastSweep < SWEEP_INTERVAL_MS) return;
  lastSweep = now.getTime();
  // Stock is released inline (this shopper may need it); provider calls to
  // close sessions wait until the response has gone out.
  running = releaseExpiredCheckouts(now, prisma, { closeSessions: false })
    .then(() => afterResponse(closeEndedPaymentSessions))
    .catch((error: unknown) => logger.error("[checkout] expiry sweep failed", error))
    .finally(() => {
      running = null;
    });
  await running;
}
