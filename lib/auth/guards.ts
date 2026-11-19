import "server-only";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";

import { credentialFingerprint, getAdminAuthConfig } from "@/lib/auth/config";
import { ADMIN_COOKIE_NAME, unsealSessionToken } from "@/lib/auth/session-cookie";
import type { AdminRole } from "@/lib/generated/prisma/enums";
import { validateAdminSession, type AdminSessionContext } from "@/lib/services/admin-sessions";
import { logAdminAction } from "@/lib/services/audit";

/**
 * The admin Data Access Layer gate. Proxy only makes an optimistic cookie
 * check; the authoritative check is here and runs in every admin layout,
 * page, Server Action, and Route Handler.
 */

export type AdminContext = AdminSessionContext;

export class AdminAuthError extends Error {
  readonly status: 401 | 403;
  constructor(status: 401 | 403 = 401, message = "Unauthorized") {
    super(message);
    this.name = "AdminAuthError";
    this.status = status;
  }
}

/** Client IP and user agent for audit rows and rate limiting. */
export async function getRequestMeta() {
  const list = await headers();
  // The first X-Forwarded-For entry is set by the hosting proxy (Vercel, Nginx…).
  const forwarded = list.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ipAddress = (forwarded || list.get("x-real-ip") || "unknown").slice(0, 64);
  return { ipAddress, userAgent: list.get("user-agent")?.slice(0, 500) ?? null };
}

/** Validates the session cookie once per request. Null when signed out. */
export const getAdminSession = cache(async (): Promise<AdminContext | null> => {
  // Always evaluated per request: revocation and credential rotation must apply
  // on the very next request, so admin data is never prerendered or prefetched
  // into a cached shell (validation also reads the clock).
  await connection();
  const config = getAdminAuthConfig();
  if (!config) return null;
  const store = await cookies();
  const token = await unsealSessionToken(store.get(ADMIN_COOKIE_NAME)?.value, config.secret);
  if (!token) return null;

  const result = await validateAdminSession(token, { fingerprint: credentialFingerprint(config) });
  if (result.ok) return result.context;
  if (result.reason === "rotated") {
    const meta = await getRequestMeta();
    await logAdminAction({
      adminUserId: null,
      action: "auth.session_invalidated",
      entityType: "admin_session",
      summary: "Session ended because admin credentials or the session version changed",
      ...meta,
    });
  }
  return null;
});

function hasRole(context: AdminContext, roles?: readonly AdminRole[]) {
  return !roles || roles.includes(context.user.role);
}

/** For admin layouts and pages: redirects signed-out visitors to the login page. */
export async function requireAdminPage(options: { roles?: readonly AdminRole[] } = {}) {
  const context = await getAdminSession();
  if (!context) redirect("/admin/login");
  if (!hasRole(context, options.roles)) redirect("/admin/dashboard?denied=1");
  return context;
}

/** For Server Actions, Route Handlers, and admin data loaders: throws when not allowed. */
export async function requireAdmin(options: { roles?: readonly AdminRole[] } = {}) {
  const context = await getAdminSession();
  if (!context) throw new AdminAuthError(401);
  if (!hasRole(context, options.roles)) throw new AdminAuthError(403, "Forbidden");
  return context;
}

/**
 * CSRF defence for admin Route Handlers (Server Actions get the same check
 * from Next.js). State-changing requests must come from this origin.
 */
export async function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) throw new AdminAuthError(403, "Cross-site request blocked");
  try {
    if (new URL(origin).host !== host) throw new AdminAuthError(403, "Cross-site request blocked");
  } catch (error) {
    if (error instanceof AdminAuthError) throw error;
    throw new AdminAuthError(403, "Cross-site request blocked");
  }
}
