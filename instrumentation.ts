import type { Instrumentation } from "next";

/**
 * Server error reporting. Next.js calls this for every uncaught error in a
 * Server Component, Route Handler, Server Action, or Proxy. Entries go
 * through the redacting logger (and MONITORING_WEBHOOK_URL when set); query
 * strings are dropped because they can carry tokens.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const { logger } = await import("@/lib/observability/logger");
  logger.error("[request] unhandled error", {
    error: error instanceof Error ? error : new Error(String(error)),
    digest:
      typeof error === "object" && error !== null && "digest" in error
        ? String((error as { digest: unknown }).digest)
        : undefined,
    method: request.method,
    path: request.path.split("?")[0],
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
  });
};
