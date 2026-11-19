import "server-only";

import { logger } from "@/lib/observability/logger";
import { isDomainError } from "@/lib/services/errors";

const NO_STORE = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_STORE });
}

const STATUS: Record<string, number> = {
  NOT_FOUND: 404,
  VALIDATION: 422,
  CONFLICT: 409,
  INVALID_TRANSITION: 409,
  UNAVAILABLE: 503,
};

/** Maps a failure to a JSON error without leaking internals. */
export function errorResponse(error: unknown, fallback: string) {
  if (isDomainError(error)) {
    const message =
      error.code === "UNAVAILABLE"
        ? "PayPal isn't available right now. Try paying by card."
        : error.message;
    return json({ error: message }, STATUS[error.code] ?? 400);
  }
  logger.error("[paypal]", error);
  return json({ error: fallback }, 500);
}

/** Reads a small JSON body; null if it isn't one. */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("content-length") ?? 0) > 4096) return null;
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
