import { connection } from "next/server";

import { logger } from "@/lib/observability/logger";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/security/tokens";
import { deleteExpiredAdminSessions } from "@/lib/services/admin-sessions";
import { releaseExpiredCheckouts } from "@/lib/services/maintenance";
import { processDueNotifications } from "@/lib/services/notifications";
import { purgeOrphanReviewPhotos } from "@/lib/services/reviews";
import { purgeExpiredRateLimits } from "@/lib/services/rate-limit";

/**
 * Scheduled job: cancels unpaid checkouts past their hold window and returns
 * their stock, then delivers queued outbox events (customer notifications). Call every 5 minutes with `Authorization: Bearer $CRON_SECRET`
 * (Vercel Cron sends this header automatically when CRON_SECRET is set).
 */
export async function GET(request: Request) {
  await connection();

  const secret = env.CRON_SECRET;
  if (!secret) {
    return Response.json(
      { error: "CRON_SECRET is not configured" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const header = request.headers.get("authorization") ?? "";
  if (!safeEqual(header, `Bearer ${secret}`)) {
    return Response.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const released = await releaseExpiredCheckouts();
  // Housekeeping: expired/revoked admin sessions and spent rate-limit windows.
  const [adminSessions, rateLimits] = await Promise.all([
    deleteExpiredAdminSessions(),
    purgeExpiredRateLimits(),
  ]);
  const outbox = await processDueNotifications();
  // Photos uploaded for reviews that were never submitted.
  const reviewPhotos = await purgeOrphanReviewPhotos();
  if (released.orders > 0 || released.cartHolds > 0) {
    logger.warn("[cron] released expired checkouts", released);
  }
  return Response.json(
    {
      ok: true,
      ...released,
      adminSessions,
      rateLimits,
      outbox,
      reviewPhotos,
      ranAt: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
