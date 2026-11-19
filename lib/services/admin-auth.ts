import "server-only";

import { credentialFingerprint, type AdminAuthConfig } from "@/lib/auth/config";
import { verifyAdminPassword } from "@/lib/auth/password";
import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import { hashToken, safeEqual } from "@/lib/security/tokens";
import { createAdminSession } from "@/lib/services/admin-sessions";
import { logAdminAction } from "@/lib/services/audit";
import { hitRateLimit, resetRateLimit } from "@/lib/services/rate-limit";

/**
 * Failed attempts allowed per window. The email bucket is keyed by the
 * *submitted* address (hashed), whether or not it is the admin's, so a
 * lockout message never reveals which emails exist.
 */
export const LOGIN_LIMITS = {
  perEmail: { limit: 5, windowMs: 15 * 60_000 },
  perIp: { limit: 20, windowMs: 15 * 60_000 },
} as const;

export type LoginRequestMeta = { ipAddress: string; userAgent: string | null };

export type LoginResult =
  | { ok: true; token: string; sessionId: string; expiresAt: Date }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "rate_limited"; retryAfterMs: number }
  | { ok: false; reason: "unconfigured" };

const ipKey = (ip: string) => `admin-login:ip:${ip}`;
const emailKey = (email: string) => `admin-login:email:${hashToken(email)}`;

/**
 * Checks email + password against the configured admin and, on success,
 * creates a database session bound to the current credential fingerprint.
 *
 * - The Argon2 verification always runs (even for a wrong email), so timing
 *   doesn't reveal whether the address matched.
 * - Every attempt is counted (per IP and per email) before any hashing work.
 * - Every outcome is audited; passwords never are.
 */
export async function attemptAdminLogin(
  input: { email: string; password: string },
  meta: LoginRequestMeta,
  {
    config,
    now = new Date(),
    db = prisma,
  }: { config: AdminAuthConfig | null; now?: Date; db?: typeof prisma },
): Promise<LoginResult> {
  if (!config) return { ok: false, reason: "unconfigured" };
  const email = input.email.trim().toLowerCase();

  // Count the attempt before checking anything, atomically, so a parallel
  // burst can't get more than `limit` guesses through. A successful sign-in
  // clears both buckets again.
  const [byIp, byEmail] = await Promise.all([
    hitRateLimit(ipKey(meta.ipAddress), LOGIN_LIMITS.perIp, { now, db }),
    hitRateLimit(emailKey(email), LOGIN_LIMITS.perEmail, { now, db }),
  ]);
  const ipBlocked = byIp.count > LOGIN_LIMITS.perIp.limit;
  const emailBlocked = byEmail.count > LOGIN_LIMITS.perEmail.limit;
  if (ipBlocked || emailBlocked) {
    await logAdminAction(
      {
        adminUserId: null,
        action: "auth.login_blocked",
        entityType: "admin_auth",
        summary: ipBlocked
          ? "Too many failed sign-ins from this IP"
          : "Too many failed sign-ins for this email",
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
      db,
    );
    return {
      ok: false,
      reason: "rate_limited",
      retryAfterMs: Math.max(
        ipBlocked ? byIp.retryAfterMs : 0,
        emailBlocked ? byEmail.retryAfterMs : 0,
      ),
    };
  }

  const passwordMatches = await verifyAdminPassword(config.passwordHash, input.password);
  const emailMatches = safeEqual(email, config.email);

  if (!passwordMatches || !emailMatches) {
    await logAdminAction(
      {
        adminUserId: null,
        action: "auth.login_failed",
        entityType: "admin_auth",
        summary: "Failed admin sign-in",
        // Whether the address matched helps spot targeted attacks; the attempted
        // address itself isn't stored (people paste passwords into email fields).
        changes: {
          knownEmail: emailMatches,
          attemptsForEmail: byEmail.count,
          attemptsFromIp: byIp.count,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
      db,
    );
    return { ok: false, reason: "invalid" };
  }

  const admin = await db.adminUser.upsert({
    where: { email: config.email },
    create: {
      email: config.email,
      name: "Store owner",
      role: "OWNER",
      // Env-managed account: the configured hash is the source of truth.
      passwordHash: config.passwordHash,
      lastLoginAt: now,
    },
    update: {
      passwordHash: config.passwordHash,
      isActive: true,
      lastLoginAt: now,
      failedLoginCount: 0,
      lockedUntil: null,
    },
    select: { id: true },
  });
  const { token, session } = await createAdminSession(
    admin.id,
    {
      fingerprint: credentialFingerprint(config),
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      now,
    },
    db,
  );
  await Promise.all([
    resetRateLimit(emailKey(email), db),
    resetRateLimit(ipKey(meta.ipAddress), db),
    logAdminAction(
      {
        adminUserId: admin.id,
        action: "auth.login",
        entityType: "admin_session",
        entityId: session.id,
        summary: "Signed in",
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
      db,
    ),
  ]);
  return { ok: true, token, sessionId: session.id, expiresAt: session.expiresAt };
}

/** Recent authentication events for the security panel. */
export async function listRecentAuthEvents(limit = 10, db: DbClient = prisma) {
  return db.adminAuditLog.findMany({
    where: { action: { startsWith: "auth." } },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, action: true, summary: true, ipAddress: true, createdAt: true },
  });
}
