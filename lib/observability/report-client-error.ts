/**
 * Sends an error caught by a client error boundary to the server log
 * (fire and forget). Only the message, digest, and path (no query) are sent.
 */
export function reportClientError(
  error: unknown,
  boundary: "store" | "checkout" | "admin" | "global",
) {
  try {
    const body = JSON.stringify({
      message: (error instanceof Error ? error.message : String(error)).slice(0, 500),
      digest:
        error instanceof Error && "digest" in error && typeof error.digest === "string"
          ? error.digest
          : undefined,
      path: window.location.pathname,
      boundary,
    });
    void fetch("/api/monitoring/client-error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Reporting must never cause another error.
  }
}
