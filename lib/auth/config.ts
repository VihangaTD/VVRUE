import "server-only";

import { createHmac } from "node:crypto";

import { env } from "@/lib/env";

export type AdminAuthConfig = {
  email: string;
  passwordHash: string;
  secret: string;
  sessionVersion: string;
};

/**
 * Admin credentials from the environment, or null when sign-in isn't
 * configured. Server-only: neither the hash nor the secret may reach a bundle.
 */
export function getAdminAuthConfig(): AdminAuthConfig | null {
  const { ADMIN_EMAIL, ADMIN_PASSWORD_HASH, AUTH_SECRET, ADMIN_SESSION_VERSION } = env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD_HASH || !AUTH_SECRET) return null;
  return {
    email: ADMIN_EMAIL,
    passwordHash: ADMIN_PASSWORD_HASH,
    secret: AUTH_SECRET,
    sessionVersion: ADMIN_SESSION_VERSION ?? "1",
  };
}

/**
 * Binds sessions to the credentials they were created with. Changing the
 * email, password hash, AUTH_SECRET, or ADMIN_SESSION_VERSION yields a new
 * fingerprint, so every older session stops validating.
 */
export function credentialFingerprint(config: AdminAuthConfig): string {
  return (
    createHmac("sha256", config.secret)
      // HMAC context kept from before the VVRUE rebrand: changing it would sign every admin out.
      .update(`vv-admin-session\n${config.email}\n${config.passwordHash}\n${config.sessionVersion}`)
      .digest("hex")
  );
}
