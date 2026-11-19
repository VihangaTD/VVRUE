import "server-only";

import { connection } from "next/server";

import {
  AdminAuthError,
  assertSameOrigin,
  requireAdmin,
  type AdminContext,
} from "@/lib/auth/guards";
import { logger } from "@/lib/observability/logger";
import type { AdminRole } from "@/lib/generated/prisma/enums";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Wraps an admin Route Handler: same-origin check for state-changing
 * methods, then session (and role) authorization on every request. Responses
 * are never cached.
 */
export function adminRoute(
  handler: (request: Request, context: AdminContext) => Promise<Response>,
  options: { roles?: readonly AdminRole[] } = {},
) {
  return async (request: Request): Promise<Response> => {
    await connection();
    try {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) await assertSameOrigin(request);
      const context = await requireAdmin({ roles: options.roles });
      const response = await handler(request, context);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } catch (error) {
      if (error instanceof AdminAuthError) {
        return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
      }
      logger.error("[admin api]", error);
      return Response.json({ error: "Internal error" }, { status: 500, headers: NO_STORE });
    }
  };
}
