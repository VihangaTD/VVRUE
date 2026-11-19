import "server-only";

import { ADMIN_SESSION_ABSOLUTE_TTL_S, ADMIN_SESSION_IDLE_TTL_S } from "@/lib/auth/session-cookie";
import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import { generateToken, hashToken, safeEqual } from "@/lib/security/tokens";

/** Fields of AdminUser that are safe to load into request context. Never includes passwordHash. */
export const adminUserSafeSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  lastLoginAt: true,
} satisfies Prisma.AdminUserSelect;

export type SafeAdminUser = Prisma.AdminUserGetPayload<{ select: typeof adminUserSafeSelect }>;

const IDLE_MS = ADMIN_SESSION_IDLE_TTL_S * 1000;
const ABSOLUTE_MS = ADMIN_SESSION_ABSOLUTE_TTL_S * 1000;
/** Activity is written at most this often (sliding the idle timeout). */
const TOUCH_INTERVAL_MS = 1000 * 60 * 5;

function nextExpiry(createdAt: Date, now: number) {
  return new Date(Math.min(now + IDLE_MS, createdAt.getTime() + ABSOLUTE_MS));
}

/**
 * Creates a session and returns the raw token exactly once (for the cookie).
 * Only the SHA-256 hash is persisted.
 */
export async function createAdminSession(
  adminUserId: string,
  options: {
    fingerprint: string;
    ipAddress?: string | null;
    userAgent?: string | null;
    now?: Date;
  },
  db: DbClient = prisma,
) {
  const token = generateToken(32);
  const now = options.now ?? new Date();
  const session = await db.adminSession.create({
    data: {
      tokenHash: hashToken(token),
      adminUserId,
      credentialFingerprint: options.fingerprint,
      createdAt: now,
      lastActiveAt: now,
      expiresAt: nextExpiry(now, now.getTime()),
      ipAddress: options.ipAddress ?? null,
      userAgent: options.userAgent?.slice(0, 500) ?? null,
    },
    select: { id: true, expiresAt: true },
  });
  return { token, session };
}

export type AdminSessionContext = {
  sessionId: string;
  expiresAt: Date;
  user: SafeAdminUser;
};

export type SessionRejection = "missing" | "revoked" | "expired" | "inactive" | "rotated";

/**
 * Resolves a token to an active session + safe user. Rejects revoked,
 * idle-expired, past-absolute-lifetime, deactivated, and credential-rotated
 * sessions (the latter are revoked on sight). Slides the idle timeout on use.
 */
export async function validateAdminSession(
  token: string | null | undefined,
  { fingerprint, now = new Date() }: { fingerprint: string; now?: Date },
  db: DbClient = prisma,
): Promise<{ ok: true; context: AdminSessionContext } | { ok: false; reason: SessionRejection }> {
  if (!token) return { ok: false, reason: "missing" };
  const session = await db.adminSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { adminUser: { select: adminUserSafeSelect } },
  });
  const at = now.getTime();
  if (!session) return { ok: false, reason: "missing" };
  if (session.revokedAt) return { ok: false, reason: "revoked" };
  if (session.expiresAt.getTime() <= at || session.createdAt.getTime() + ABSOLUTE_MS <= at) {
    return { ok: false, reason: "expired" };
  }
  if (!session.adminUser.isActive) return { ok: false, reason: "inactive" };
  if (!safeEqual(session.credentialFingerprint, fingerprint)) {
    await db.adminSession.update({ where: { id: session.id }, data: { revokedAt: now } });
    return { ok: false, reason: "rotated" };
  }

  let { expiresAt } = session;
  if (at - session.lastActiveAt.getTime() > TOUCH_INTERVAL_MS) {
    expiresAt = nextExpiry(session.createdAt, at);
    await db.adminSession.update({
      where: { id: session.id },
      data: { lastActiveAt: now, expiresAt },
    });
  }
  return { ok: true, context: { sessionId: session.id, expiresAt, user: session.adminUser } };
}

export async function revokeAdminSession(token: string, db: DbClient = prisma) {
  const { count } = await db.adminSession.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return count;
}

/** Signs a user out everywhere, optionally keeping one session (the current one). */
export async function revokeAllAdminSessions(
  adminUserId: string,
  { exceptSessionId }: { exceptSessionId?: string } = {},
  db: DbClient = prisma,
) {
  const { count } = await db.adminSession.updateMany({
    where: {
      adminUserId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date() },
  });
  return count;
}

/** Active sessions for the security panel. Never returns token hashes. */
export async function listActiveAdminSessions(
  adminUserId: string,
  now = new Date(),
  db: DbClient = prisma,
) {
  return db.adminSession.findMany({
    where: { adminUserId, revokedAt: null, expiresAt: { gt: now } },
    orderBy: { lastActiveAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      lastActiveAt: true,
      expiresAt: true,
      ipAddress: true,
      userAgent: true,
    },
  });
}

export async function deleteExpiredAdminSessions(now = new Date(), db: DbClient = prisma) {
  const { count } = await db.adminSession.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: new Date(now.getTime() - 86_400_000) } }],
    },
  });
  return count;
}
