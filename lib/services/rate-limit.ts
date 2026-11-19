import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";

export type RateLimitRule = { limit: number; windowMs: number };
export type RateLimitState = { count: number; limited: boolean; retryAfterMs: number };

/** Current state of a bucket without changing it. */
export async function peekRateLimit(
  key: string,
  rule: RateLimitRule,
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
): Promise<RateLimitState> {
  const bucket = await db.rateLimitBucket.findUnique({ where: { key } });
  if (!bucket || bucket.resetAt <= now) return { count: 0, limited: false, retryAfterMs: 0 };
  return {
    count: bucket.count,
    limited: bucket.count >= rule.limit,
    retryAfterMs: bucket.resetAt.getTime() - now.getTime(),
  };
}

/**
 * Counts one event in a fixed window. A single atomic upsert, so concurrent
 * requests on any server instance can't slip past the limit.
 */
export async function hitRateLimit(
  key: string,
  rule: RateLimitRule,
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
): Promise<RateLimitState> {
  const resetAt = new Date(now.getTime() + rule.windowMs);
  const [row] = await db.$queryRaw<Array<{ count: number; resetAt: Date }>>`
    INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
    VALUES (${key}, 1, ${resetAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now}
                     THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= ${now}
                       THEN ${resetAt} ELSE "RateLimitBucket"."resetAt" END
    RETURNING "count", "resetAt"`;
  const count = row?.count ?? 1;
  const until = row?.resetAt ?? resetAt;
  return {
    count,
    limited: count >= rule.limit,
    retryAfterMs: Math.max(0, until.getTime() - now.getTime()),
  };
}

export async function resetRateLimit(key: string, db: DbClient = prisma) {
  await db.rateLimitBucket.deleteMany({ where: { key } });
}

export async function purgeExpiredRateLimits(now = new Date(), db: DbClient = prisma) {
  const { count } = await db.rateLimitBucket.deleteMany({ where: { resetAt: { lte: now } } });
  return count;
}
