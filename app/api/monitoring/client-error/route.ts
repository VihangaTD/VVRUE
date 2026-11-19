import { connection } from "next/server";
import { z } from "zod";

import { logger } from "@/lib/observability/logger";
import { hashToken } from "@/lib/security/tokens";
import { hitRateLimit } from "@/lib/services/rate-limit";

const reportSchema = z.object({
  message: z.string().max(500),
  digest: z.string().max(100).optional(),
  path: z.string().max(300),
  boundary: z.enum(["store", "checkout", "admin", "global"]),
});

/**
 * Errors caught by the browser's error boundaries, so failures that only
 * happen client-side still reach the logs and monitoring. Same-origin only,
 * rate limited, no personal data (path without query, message redacted).
 */
export async function POST(request: Request) {
  await connection();
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return new Response(null, { status: 403 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limit = await hitRateLimit(`client-error:${hashToken(ip)}`, {
    limit: 21,
    windowMs: 10 * 60_000,
  });
  if (limit.count > 20) return new Response(null, { status: 429 });
  const parsed = reportSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  logger.error("[client] error boundary", {
    ...parsed.data,
    path: parsed.data.path.split("?")[0],
  });
  return new Response(null, { status: 204 });
}
