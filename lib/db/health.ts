import "server-only";

import { prisma } from "@/lib/db/prisma";

export type DatabaseHealth =
  { status: "up"; latencyMs: number } | { status: "down"; error: string };

/** Runs a trivial query to confirm the database is reachable. */
export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const startedAt = performance.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { status: "up", latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    return {
      status: "down",
      error: error instanceof Error ? error.message : "Unknown database error",
    };
  }
}
