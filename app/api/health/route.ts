import { connection } from "next/server";

import { logger } from "@/lib/observability/logger";
import { checkDatabaseHealth } from "@/lib/db/health";

/**
 * Liveness/readiness probe for uptime monitors and deploy checks.
 * Always evaluated at request time; never prerendered.
 */
export async function GET() {
  await connection();

  const database = await checkDatabaseHealth();
  const healthy = database.status === "up";

  if (!healthy) {
    logger.error("[health] database check failed:", database.error);
  }

  return Response.json(
    {
      status: healthy ? "ok" : "degraded",
      database: healthy
        ? { status: "up", latencyMs: database.latencyMs }
        : // Never leak connection details to the public.
          { status: "down" },
      timestamp: new Date().toISOString(),
    },
    {
      status: healthy ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
