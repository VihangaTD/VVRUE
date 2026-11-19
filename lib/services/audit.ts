import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";

export type AuditEntry = {
  adminUserId: string | null;
  /** Dotted verb: "product.update", "order.refund", "auth.login_failed"… */
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  /** Structured context. Must never contain secrets, tokens, or password hashes. */
  changes?: Prisma.InputJsonValue;
  ipAddress?: string | null;
  userAgent?: string | null;
};

const REDACTED_KEYS = /password|secret|token|hash|authorization|cookie/i;

/** Recursively replaces values under sensitive-looking keys. */
export function redactSensitive(value: unknown): Prisma.InputJsonValue {
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        REDACTED_KEYS.test(key) ? "[redacted]" : redactSensitive(inner),
      ]),
    );
  }
  return (value ?? null) as Prisma.InputJsonValue;
}

/** Writes an audit row. Pass a transaction client to make it atomic with the change. */
export async function logAdminAction(entry: AuditEntry, db: DbClient = prisma) {
  return db.adminAuditLog.create({
    data: {
      adminUserId: entry.adminUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      summary: entry.summary,
      changes: entry.changes === undefined ? undefined : redactSensitive(entry.changes),
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent?.slice(0, 500),
    },
  });
}

export async function listAuditLog(
  {
    entityType,
    entityId,
    actionPrefix,
    q,
    page = 1,
    pageSize = 50,
  }: {
    entityType?: string;
    entityId?: string;
    /** e.g. "auth." or "media." */
    actionPrefix?: string;
    /** Matches summary, action, or IP. */
    q?: string;
    page?: number;
    pageSize?: number;
  } = {},
  db: DbClient = prisma,
) {
  const term = q?.trim();
  const where: Prisma.AdminAuditLogWhereInput = {
    ...(entityType ? { entityType } : {}),
    ...(entityId ? { entityId } : {}),
    ...(actionPrefix ? { action: { startsWith: actionPrefix } } : {}),
    ...(term
      ? {
          OR: [
            { summary: { contains: term, mode: "insensitive" } },
            { action: { contains: term, mode: "insensitive" } },
            { ipAddress: { contains: term } },
          ],
        }
      : {}),
  };
  const [total, items] = await Promise.all([
    db.adminAuditLog.count({ where }),
    db.adminAuditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { adminUser: { select: { name: true, email: true } } },
    }),
  ]);
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}
