"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { logger } from "@/lib/observability/logger";
import { adminAction } from "@/lib/auth/admin-action";
import { getAdminAuthConfig } from "@/lib/auth/config";
import { getAdminSession, getRequestMeta } from "@/lib/auth/guards";
import { safeAdminNext } from "@/lib/auth/redirect";
import {
  ADMIN_COOKIE_NAME,
  adminCookieOptions,
  sealSessionToken,
  unsealSessionToken,
} from "@/lib/auth/session-cookie";
import { attemptAdminLogin } from "@/lib/services/admin-auth";
import { revokeAdminSession, revokeAllAdminSessions } from "@/lib/services/admin-sessions";
import { logAdminAction } from "@/lib/services/audit";

export type LoginState = {
  error: string | null;
  email: string;
  /** Increments per failed submit so the UI can re-announce identical errors. */
  attempt: number;
};

/** One message for every credential failure, so responses never confirm an account. */
const GENERIC_ERROR = "Incorrect email or password.";

const loginSchema = z.object({
  email: z.string().trim().max(254),
  // Bounded so a huge body can't be used to burn hashing time.
  password: z.string().min(1).max(1024),
  next: z.string().max(512).optional(),
});

/**
 * Admin sign-in. Credentials are verified only here, on the server; the
 * browser receives an encrypted session cookie and nothing else. CSRF:
 * Server Actions are POST-only and Next.js rejects requests whose Origin
 * doesn't match the host; the session cookie is SameSite=Strict.
 */
export async function loginAction(previous: LoginState, formData: FormData): Promise<LoginState> {
  const attempt = (previous?.attempt ?? 0) + 1;
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  const email =
    typeof formData.get("email") === "string" ? String(formData.get("email")).slice(0, 254) : "";
  if (!parsed.success) return { error: GENERIC_ERROR, email, attempt };

  const config = getAdminAuthConfig();
  const result = await attemptAdminLogin(
    { email: parsed.data.email, password: parsed.data.password },
    await getRequestMeta(),
    { config },
  );

  if (!result.ok) {
    if (result.reason === "rate_limited") {
      const minutes = Math.max(1, Math.ceil(result.retryAfterMs / 60_000));
      return {
        error: `Too many sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
        email,
        attempt,
      };
    }
    if (result.reason === "unconfigured") {
      logger.error("[admin auth] ADMIN_EMAIL, ADMIN_PASSWORD_HASH, and AUTH_SECRET must be set.");
      return { error: "Sign-in is unavailable right now.", email, attempt };
    }
    return { error: GENERIC_ERROR, email, attempt };
  }

  const store = await cookies();
  store.set(
    ADMIN_COOKIE_NAME,
    await sealSessionToken(result.token, config?.secret ?? ""),
    adminCookieOptions,
  );
  redirect(safeAdminNext(parsed.data.next));
}

/** Ends the current session in the database and clears the cookie. */
export async function logoutAction(): Promise<void> {
  const config = getAdminAuthConfig();
  const store = await cookies();
  const context = await getAdminSession();
  const token = await unsealSessionToken(store.get(ADMIN_COOKIE_NAME)?.value, config?.secret);
  if (token) await revokeAdminSession(token);
  if (context) {
    await logAdminAction({
      adminUserId: context.user.id,
      action: "auth.logout",
      entityType: "admin_session",
      entityId: context.sessionId,
      summary: "Signed out",
      ...(await getRequestMeta()),
    });
  }
  store.delete({ name: ADMIN_COOKIE_NAME, path: "/" });
  redirect("/admin/login?signedOut=1");
}

/** Signs this admin out of every other browser and device. */
export const revokeOtherSessionsAction = adminAction(
  z.object({}),
  async (_input, { context, audit }) => {
    const revoked = await revokeAllAdminSessions(context.user.id, {
      exceptSessionId: context.sessionId,
    });
    await audit({
      action: "auth.sessions_revoked",
      entityType: "admin_session",
      summary: `Signed out ${revoked} other session${revoked === 1 ? "" : "s"}`,
      changes: { revoked },
    });
    return { revoked };
  },
);
