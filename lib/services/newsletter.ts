import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import { generateToken, hashToken } from "@/lib/security/tokens";
import { emailSchema } from "@/lib/validations/common";

export type SubscribeResult =
  | {
      status: "confirmation_required";
      subscriberId: string;
      confirmToken: string;
      unsubscribeToken: string;
    }
  /** Single opt-in (double opt-in turned off in Settings): active straight away. */
  | { status: "subscribed"; subscriberId: string; unsubscribeToken: string }
  | { status: "already_subscribed" }
  /** A confirmation was sent moments ago; don't send another (anti email-bombing). */
  | { status: "recently_requested" };

/** Minimum gap between confirmation emails to the same address. */
export const CONFIRMATION_RESEND_INTERVAL_MS = 2 * 60_000;

/**
 * Newsletter signup, only ever from an explicit consent (never from a
 * purchase). With double opt-in (the default) the address stays PENDING until
 * the emailed link is clicked; re-subscribing issues a fresh token. The raw
 * token is returned once so the caller can email it; only its hash is stored.
 * One row per address: duplicates are impossible (unique email).
 */
export async function subscribeToNewsletter(
  rawEmail: string,
  source: string,
  {
    doubleOptIn = true,
    consentVersion,
    ipHash,
    db = prisma,
  }: { doubleOptIn?: boolean; consentVersion: string; ipHash?: string; db?: DbClient },
): Promise<SubscribeResult> {
  const email = emailSchema.parse(rawEmail);
  const existing = await db.newsletterSubscriber.findUnique({ where: { email } });
  if (existing?.status === "SUBSCRIBED") return { status: "already_subscribed" };

  if (!doubleOptIn) {
    const now = new Date();
    const subscriber = await db.newsletterSubscriber.upsert({
      where: { email },
      create: {
        email,
        source,
        status: "SUBSCRIBED",
        unsubscribeToken: generateToken(),
        consentAt: now,
        consentVersion,
        ipHash,
        confirmedAt: now,
      },
      update: {
        status: "SUBSCRIBED",
        source,
        consentAt: now,
        consentVersion,
        ipHash,
        confirmedAt: now,
        confirmTokenHash: null,
        unsubscribedAt: null,
      },
    });
    return {
      status: "subscribed",
      subscriberId: subscriber.id,
      unsubscribeToken: subscriber.unsubscribeToken,
    };
  }
  if (
    existing?.status === "PENDING" &&
    Date.now() - existing.updatedAt.getTime() < CONFIRMATION_RESEND_INTERVAL_MS
  ) {
    return { status: "recently_requested" };
  }

  const confirmToken = generateToken();
  const subscriber = await db.newsletterSubscriber.upsert({
    where: { email },
    create: {
      email,
      source,
      status: "PENDING",
      confirmTokenHash: hashToken(confirmToken),
      unsubscribeToken: generateToken(),
      consentVersion,
      ipHash,
    },
    update: {
      status: "PENDING",
      source,
      confirmTokenHash: hashToken(confirmToken),
      consentAt: new Date(),
      consentVersion,
      ipHash,
      unsubscribedAt: null,
    },
  });
  return {
    status: "confirmation_required",
    subscriberId: subscriber.id,
    confirmToken,
    unsubscribeToken: subscriber.unsubscribeToken,
  };
}

export async function confirmNewsletterSubscription(token: string, db: DbClient = prisma) {
  if (!token) return null;
  const subscriber = await db.newsletterSubscriber.findUnique({
    where: { confirmTokenHash: hashToken(token) },
  });
  // An unsubscribed address can't be re-activated by an old confirmation link.
  if (!subscriber || subscriber.status !== "PENDING") return null;
  return db.newsletterSubscriber.update({
    where: { id: subscriber.id },
    data: { status: "SUBSCRIBED", confirmedAt: new Date(), confirmTokenHash: null },
  });
}

export async function unsubscribeFromNewsletter(unsubscribeToken: string, db: DbClient = prisma) {
  if (!unsubscribeToken) return null;
  const subscriber = await db.newsletterSubscriber.findUnique({ where: { unsubscribeToken } });
  if (!subscriber) return null;
  if (subscriber.status === "UNSUBSCRIBED") return subscriber;
  return db.newsletterSubscriber.update({
    where: { id: subscriber.id },
    data: { status: "UNSUBSCRIBED", unsubscribedAt: new Date(), confirmTokenHash: null },
  });
}

// -----------------------------------------------------------------------------
// Admin
// -----------------------------------------------------------------------------

export type SubscriberFilters = {
  status?: "PENDING" | "SUBSCRIBED" | "UNSUBSCRIBED";
  q?: string;
  page: number;
  pageSize: number;
};

function subscriberWhere(filters: Pick<SubscriberFilters, "status" | "q">) {
  return {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.q ? { email: { contains: filters.q.trim(), mode: "insensitive" as const } } : {}),
  };
}

export async function listSubscribers(filters: SubscriberFilters, db: DbClient = prisma) {
  const where = subscriberWhere(filters);
  const [total, rows, counts] = await Promise.all([
    db.newsletterSubscriber.count({ where }),
    db.newsletterSubscriber.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      select: {
        id: true,
        email: true,
        status: true,
        source: true,
        consentAt: true,
        consentVersion: true,
        confirmedAt: true,
        unsubscribedAt: true,
        createdAt: true,
      },
    }),
    db.newsletterSubscriber.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  return {
    rows,
    total,
    page: filters.page,
    pageSize: filters.pageSize,
    pageCount: Math.max(1, Math.ceil(total / filters.pageSize)),
    counts: Object.fromEntries(counts.map((group) => [group.status, group._count._all])) as Partial<
      Record<"PENDING" | "SUBSCRIBED" | "UNSUBSCRIBED", number>
    >,
  };
}

/** Subscribers as CSV rows (header first), for export. */
export async function subscriberCsvRows(
  filters: Pick<SubscriberFilters, "status" | "q">,
  db: DbClient = prisma,
) {
  const rows = await db.newsletterSubscriber.findMany({
    where: subscriberWhere(filters),
    orderBy: { createdAt: "asc" },
    take: 50_000,
    select: {
      email: true,
      status: true,
      source: true,
      consentAt: true,
      consentVersion: true,
      confirmedAt: true,
      unsubscribedAt: true,
    },
  });
  const iso = (date: Date | null) => (date ? date.toISOString() : "");
  return [
    [
      "email",
      "status",
      "source",
      "consent_at",
      "consent_version",
      "confirmed_at",
      "unsubscribed_at",
    ],
    ...rows.map((row) => [
      row.email,
      row.status,
      row.source,
      iso(row.consentAt),
      row.consentVersion,
      iso(row.confirmedAt),
      iso(row.unsubscribedAt),
    ]),
  ];
}

/** Unsubscribes on the subscriber's request (e.g. a reply asking to stop). */
export async function unsubscribeSubscriberById(id: string, db: DbClient = prisma) {
  const subscriber = await db.newsletterSubscriber.findUnique({ where: { id } });
  if (!subscriber) return null;
  if (subscriber.status === "UNSUBSCRIBED") return subscriber;
  return db.newsletterSubscriber.update({
    where: { id },
    data: { status: "UNSUBSCRIBED", unsubscribedAt: new Date(), confirmTokenHash: null },
  });
}
