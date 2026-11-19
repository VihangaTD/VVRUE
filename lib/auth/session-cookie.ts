import { sealData, unsealData } from "iron-session";

/**
 * Admin session cookie. The value is an iron-session seal (encrypted and
 * authenticated with AUTH_SECRET) around a random session token whose
 * SHA-256 hash is stored in AdminSession. A forged or tampered cookie fails
 * the seal check before any database lookup; a stolen database can't mint
 * cookies; and revocation happens in the database.
 *
 * Deliberately free of `server-only` and database imports so Proxy can run
 * the same optimistic check.
 */

/** Hard cap on a session's life, whatever the activity. */
export const ADMIN_SESSION_ABSOLUTE_TTL_S = 12 * 60 * 60;
/** Sessions end after this long without a request. */
export const ADMIN_SESSION_IDLE_TTL_S = 2 * 60 * 60;

const isProduction = process.env.NODE_ENV === "production";

/**
 * `__Host-` (production) pins the cookie to this exact host over HTTPS with
 * path "/", so subdomains can't set or read it. Browsers reject that prefix
 * without Secure, so local HTTP development uses a plain name.
 */
export const ADMIN_COOKIE_NAME = isProduction ? "__Host-vv_admin" : "vv_admin";

export const adminCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  // Strict: the browser never sends the admin cookie on cross-site requests.
  sameSite: "strict",
  path: "/",
  maxAge: ADMIN_SESSION_ABSOLUTE_TTL_S,
} as const;

type SealedSession = { t: string; v: 1 };

export function sealSessionToken(token: string, secret: string): Promise<string> {
  return sealData({ t: token, v: 1 } satisfies SealedSession, {
    password: secret,
    ttl: ADMIN_SESSION_ABSOLUTE_TTL_S,
  });
}

/** The session token inside a cookie, or null when the seal is invalid or expired. */
export async function unsealSessionToken(
  cookieValue: string | null | undefined,
  secret: string | null | undefined,
): Promise<string | null> {
  if (!cookieValue || !secret || cookieValue.length > 2048) return null;
  try {
    const data = await unsealData<Partial<SealedSession>>(cookieValue, {
      password: secret,
      ttl: ADMIN_SESSION_ABSOLUTE_TTL_S,
    });
    return data.v === 1 && typeof data.t === "string" && data.t.length >= 32 ? data.t : null;
  } catch {
    return null;
  }
}
