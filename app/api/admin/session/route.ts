import { cookies } from "next/headers";

import { adminRoute } from "@/lib/auth/admin-route";
import { getAdminAuthConfig } from "@/lib/auth/config";
import { getRequestMeta } from "@/lib/auth/guards";
import { ADMIN_COOKIE_NAME, unsealSessionToken } from "@/lib/auth/session-cookie";
import { revokeAdminSession } from "@/lib/services/admin-sessions";
import { logAdminAction } from "@/lib/services/audit";

/** Who is signed in (for admin client code). Returns only non-sensitive fields. */
export const GET = adminRoute(async (_request, context) =>
  Response.json({
    user: { email: context.user.email, name: context.user.name, role: context.user.role },
    expiresAt: context.expiresAt.toISOString(),
  }),
);

/** Ends the current session (API equivalent of Sign out). Same-origin only. */
export const DELETE = adminRoute(async (_request, context) => {
  const store = await cookies();
  const token = await unsealSessionToken(
    store.get(ADMIN_COOKIE_NAME)?.value,
    getAdminAuthConfig()?.secret,
  );
  if (token) await revokeAdminSession(token);
  await logAdminAction({
    adminUserId: context.user.id,
    action: "auth.logout",
    entityType: "admin_session",
    entityId: context.sessionId,
    summary: "Signed out (API)",
    ...(await getRequestMeta()),
  });
  store.delete({ name: ADMIN_COOKIE_NAME, path: "/" });
  return new Response(null, { status: 204 });
});
