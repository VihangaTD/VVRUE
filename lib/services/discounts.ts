import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient, TransactionClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  computeDiscount,
  isLineDiscountable,
  type DiscountableLine,
  type DiscountRule,
} from "@/lib/pricing";

export type DiscountRejection =
  | "NOT_FOUND"
  | "INACTIVE"
  | "NOT_STARTED"
  | "EXPIRED"
  | "USAGE_LIMIT_REACHED"
  | "CUSTOMER_LIMIT_REACHED"
  | "MINIMUM_NOT_MET"
  | "CURRENCY_MISMATCH"
  | "NOT_APPLICABLE"
  | "FIRST_ORDER_ONLY";

export const DISCOUNT_REJECTION_MESSAGES: Record<DiscountRejection, string> = {
  NOT_FOUND: "That code doesn't exist.",
  INACTIVE: "That code is no longer active.",
  NOT_STARTED: "That code isn't active yet.",
  EXPIRED: "That code has expired.",
  USAGE_LIMIT_REACHED: "That code has reached its usage limit.",
  CUSTOMER_LIMIT_REACHED: "You've already used that code.",
  MINIMUM_NOT_MET: "Your order doesn't meet the minimum for that code yet.",
  CURRENCY_MISMATCH: "That code can't be used with this currency.",
  NOT_APPLICABLE: "That code doesn't apply to anything in your bag.",
  FIRST_ORDER_ONLY: "That code is for first orders only.",
};

const discountWithTargets = {
  products: { select: { productId: true } },
  collections: { select: { collectionId: true } },
} satisfies Prisma.DiscountInclude;

export type DiscountWithTargets = Prisma.DiscountGetPayload<{
  include: typeof discountWithTargets;
}>;

export type DiscountCheck =
  | {
      ok: true;
      discount: DiscountWithTargets;
      rule: DiscountRule;
      /** First-order code accepted provisionally: no email yet to verify it against. */
      firstOrderPending: boolean;
    }
  | {
      ok: false;
      reason: DiscountRejection;
      discount?: DiscountWithTargets;
      minimumSubtotal?: number;
    };

export function normalizeDiscountCode(code: string): string {
  return code.trim().toUpperCase();
}

export function toDiscountRule(discount: DiscountWithTargets): DiscountRule {
  return {
    code: discount.code,
    type: discount.type,
    value: discount.value,
    currency: discount.currency,
    minimumSubtotal: discount.minimumSubtotal,
    maxAmount: discount.maxDiscountAmount,
    targets: {
      appliesTo: discount.appliesTo,
      productIds: discount.products.map((row) => row.productId),
      collectionIds: discount.collections.map((row) => row.collectionId),
      excludeSaleItems: discount.excludeSaleItems,
    },
  };
}

/**
 * True when the email already has an order that was paid (even if later
 * refunded). Guest checkout identifies shoppers by email, so this is the
 * strongest first-order check available without customer accounts.
 */
export async function hasPreviousPaidOrder(email: string, db: DbClient = prisma) {
  const previous = await db.order.findFirst({
    where: {
      email: { equals: email.trim(), mode: "insensitive" },
      paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"] },
    },
    select: { id: true },
  });
  return previous !== null;
}

/**
 * Validates a code against time window, usage limits, per-customer limits,
 * first-order rules, minimum subtotal, targeting, and currency. Pure lookup:
 * claims nothing. Pass `lines` so product/collection codes can be checked.
 */
export async function checkDiscountCode(
  code: string,
  context: {
    subtotal: number;
    currency: string;
    email?: string | null;
    now?: Date;
    lines?: ReadonlyArray<DiscountableLine & { lineSubtotal: number }>;
  },
  db: DbClient = prisma,
): Promise<DiscountCheck> {
  const now = context.now ?? new Date();
  const discount = await db.discount.findUnique({
    where: { code: normalizeDiscountCode(code) },
    include: discountWithTargets,
  });
  if (!discount) return { ok: false, reason: "NOT_FOUND" };
  if (!discount.isActive) return { ok: false, reason: "INACTIVE", discount };
  if (discount.startsAt && discount.startsAt > now)
    return { ok: false, reason: "NOT_STARTED", discount };
  if (discount.endsAt && discount.endsAt <= now) return { ok: false, reason: "EXPIRED", discount };
  if (discount.usageLimit !== null && discount.usageCount >= discount.usageLimit) {
    return { ok: false, reason: "USAGE_LIMIT_REACHED", discount };
  }
  if (discount.perCustomerLimit !== null && context.email) {
    const used = await db.discountRedemption.count({
      where: { discountId: discount.id, email: context.email.toLowerCase() },
    });
    if (used >= discount.perCustomerLimit) {
      return { ok: false, reason: "CUSTOMER_LIMIT_REACHED", discount };
    }
  }

  if (discount.firstOrderOnly && context.email && (await hasPreviousPaidOrder(context.email, db))) {
    return { ok: false, reason: "FIRST_ORDER_ONLY", discount };
  }

  const rule = toDiscountRule(discount);
  const eligibleSubtotal = context.lines
    ? context.lines
        .filter((line) => isLineDiscountable(rule.targets, line))
        .reduce((sum, line) => sum + line.lineSubtotal, 0)
    : context.subtotal;
  const outcome = computeDiscount(rule, context.subtotal, context.currency, eligibleSubtotal);
  if (!outcome.ok) {
    return {
      ok: false,
      reason: outcome.reason,
      discount,
      minimumSubtotal: outcome.minimumSubtotal,
    };
  }
  return {
    ok: true,
    discount,
    rule,
    firstOrderPending: discount.firstOrderOnly && !context.email,
  };
}

/**
 * Atomically consumes one use of a code. Returns false if the limit was hit
 * by a concurrent checkout between validation and claiming.
 */
export async function claimDiscountUsage(tx: TransactionClient, discountId: string) {
  const updated = await tx.$executeRaw`
    UPDATE "Discount" SET "usageCount" = "usageCount" + 1, "updatedAt" = NOW()
    WHERE "id" = ${discountId} AND ("usageLimit" IS NULL OR "usageCount" < "usageLimit")`;
  return updated === 1;
}

/** Gives back the use claimed by an order that was cancelled before payment. */
export async function releaseDiscountUsage(tx: TransactionClient, orderId: string) {
  const redemptions = await tx.discountRedemption.findMany({ where: { orderId } });
  for (const redemption of redemptions) {
    await tx.$executeRaw`
      UPDATE "Discount" SET "usageCount" = GREATEST("usageCount" - 1, 0), "updatedAt" = NOW()
      WHERE "id" = ${redemption.discountId}`;
  }
  await tx.discountRedemption.deleteMany({ where: { orderId } });
  return redemptions.length;
}

export async function listDiscounts(db: DbClient = prisma) {
  return db.discount.findMany({
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
    include: { _count: { select: { redemptions: true } }, campaign: { select: { name: true } } },
  });
}
