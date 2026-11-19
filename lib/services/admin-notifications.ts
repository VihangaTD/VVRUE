import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { EmailStatus } from "@/lib/generated/prisma/enums";

/**
 * Admin views over notification delivery: notifications that need a person
 * (failed after retries, or retrying), the email log with delivery status,
 * and contact form messages.
 */

export async function listNotificationsNeedingAttention(limit = 50) {
  return prisma.outboxEvent.findMany({
    where: {
      OR: [{ status: "FAILED" }, { status: "PENDING", attempts: { gt: 0 } }],
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
    select: {
      id: true,
      type: true,
      status: true,
      attempts: true,
      lastError: true,
      availableAt: true,
      createdAt: true,
      order: { select: { id: true, orderNumber: true } },
    },
  });
}

export const EMAIL_STATUSES = [
  "QUEUED",
  "SENT",
  "DELIVERED",
  "BOUNCED",
  "COMPLAINED",
  "FAILED",
] as const satisfies readonly EmailStatus[];

export async function listEmailLog(filters: {
  status?: EmailStatus;
  q?: string;
  page: number;
  pageSize: number;
}) {
  const q = filters.q?.trim();
  const where = {
    ...(filters.status ? { status: filters.status } : {}),
    ...(q
      ? {
          OR: [
            { toEmail: { contains: q, mode: "insensitive" as const } },
            { subject: { contains: q, mode: "insensitive" as const } },
            { template: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.emailEvent.count({ where }),
    prisma.emailEvent.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: {
        id: true,
        template: true,
        toEmail: true,
        subject: true,
        status: true,
        attempts: true,
        error: true,
        createdAt: true,
        sentAt: true,
        order: { select: { id: true, orderNumber: true } },
      },
    }),
  ]);
  return {
    rows,
    total,
    page: filters.page,
    pageSize: filters.pageSize,
    pageCount: Math.max(1, Math.ceil(total / filters.pageSize)),
  };
}

export async function emailStatusCounts(since: Date) {
  const groups = await prisma.emailEvent.groupBy({
    by: ["status"],
    where: { createdAt: { gte: since } },
    _count: { _all: true },
  });
  return Object.fromEntries(groups.map((group) => [group.status, group._count._all])) as Partial<
    Record<EmailStatus, number>
  >;
}

export async function listContactMessages(limit = 20) {
  return prisma.contactMessage.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}

/** Masks an address for lists (a•••@example.com): the log is for delivery status, not contacts. */
export function maskEmail(email: string) {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}${"•".repeat(Math.min(3, Math.max(1, local.length - 1)))}@${domain}`;
}
