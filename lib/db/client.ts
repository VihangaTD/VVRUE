import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/lib/generated/prisma/client";
import { env } from "@/lib/env";

function createPrismaClient() {
  const adapter = new PrismaPg({
    connectionString: env.DATABASE_URL,
    // Serverless instances each hold their own pool: keep it small and let
    // idle connections go quickly so suspended instances don't exhaust the
    // database's connection limit.
    max: env.DATABASE_POOL_MAX,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

const globalForPrisma = globalThis as unknown as {
  prisma?: ReturnType<typeof createPrismaClient>;
};

/**
 * Shared Prisma client, reused across hot reloads in development and across
 * bundles in production.
 * App code imports it via `@/lib/db/prisma` (guarded by `server-only`);
 * only Proxy imports this module directly, because Proxy does not run in
 * the React Server environment that `server-only` checks for.
 */
export const prisma = globalForPrisma.prisma ?? createPrismaClient();

// One pool per process, also in production, where Proxy and the app can
// load this module separately.
globalForPrisma.prisma = prisma;
