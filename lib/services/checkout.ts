import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient, TransactionClient } from "@/lib/db/types";
import {
  isShippableCountry,
  shippingMethodsFor,
  taxRateFor,
  type Destination,
} from "@/lib/checkout/rules";
import { calculateTotals, resolveUnitPrice, type Totals } from "@/lib/pricing";
import { generateToken } from "@/lib/security/tokens";
import { upsertCustomerByEmail } from "@/lib/services/customers";
import {
  DISCOUNT_REJECTION_MESSAGES,
  checkDiscountCode,
  claimDiscountUsage,
  releaseDiscountUsage,
  type DiscountRejection,
} from "@/lib/services/discounts";
import { DomainError, isUniqueConstraintError } from "@/lib/services/errors";
import { releaseOrderReservations, reserveStock } from "@/lib/services/inventory";
import { activePromotionsInclude, toCampaignRules } from "@/lib/services/promotions";
import { getSettings } from "@/lib/services/settings";
import { createOrderSchema, type CreateOrderInput } from "@/lib/validations/checkout";

// -----------------------------------------------------------------------------
// Quotes: server-side pricing of a set of lines
// -----------------------------------------------------------------------------

export type QuoteLineIssue = "UNAVAILABLE" | "INSUFFICIENT_STOCK" | "CURRENCY_MISMATCH";

export type QuoteLine = {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  variantTitle: string;
  sku: string;
  size: string;
  color: string;
  imageUrl: string | null;
  unitPrice: number;
  compareAtPrice: number | null;
  quantity: number;
  available: number;
  lineSubtotal: number;
  lineDiscount: number;
  lineTotal: number;
  issue: QuoteLineIssue | null;
};

export type QuoteShippingMethod = {
  code: string;
  name: string;
  description?: string;
  price: number;
  minDays: number;
  maxDays: number;
};

export type Quote = {
  currency: string;
  lines: QuoteLine[];
  totals: Totals;
  discount:
    | {
        status: "applied";
        id: string;
        code: string;
        amount: number;
        freeShipping: boolean;
        /** First-order code not yet verified (no email yet); checked when the order is placed. */
        firstOrderPending: boolean;
      }
    | { status: "rejected"; code: string; reason: DiscountRejection; message: string }
    | null;
  shippingMethod: QuoteShippingMethod | null;
  /** Methods offered for the destination (all methods until it's known). */
  shippingMethods: QuoteShippingMethod[];
  freeShippingThreshold: number | null;
  /** Method the threshold (or a free-shipping code) makes free. */
  freeShippingMethodCode: string;
  taxLabel: string;
  taxRateBps: number;
  /** True until a shipping address is known: tax uses the default rate. */
  taxIsEstimate: boolean;
  /** True when every line can be purchased as-is. */
  isPurchasable: boolean;
};

export type QuoteInput = {
  lines: ReadonlyArray<{ variantId: string; quantity: number }>;
  currency: string;
  discountCode?: string | null;
  email?: string | null;
  shippingMethodCode?: string | null;
  /** Shipping address country/region; selects shipping methods and tax rate. */
  destination?: Destination | null;
  /**
   * Units this shopper already holds through their own pending checkout.
   * They count as available to them, so their bag isn't flagged by its own hold.
   */
  heldQuantities?: ReadonlyMap<string, number>;
};

/**
 * Prices lines purely from the database (variant overrides, compare-at,
 * active campaigns), validates the discount code, and applies shipping and tax
 * settings. Used for cart display and, inside a transaction, order creation.
 */
export async function buildQuote(
  input: QuoteInput,
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
): Promise<Quote> {
  const { shipping, tax } = await getSettings(["shipping", "tax"] as const, db);

  const variants = await db.productVariant.findMany({
    where: { id: { in: input.lines.map((line) => line.variantId) } },
    select: {
      id: true,
      sku: true,
      size: true,
      color: true,
      price: true,
      compareAtPrice: true,
      stock: true,
      reservedStock: true,
      isActive: true,
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          isActive: true,
          basePrice: true,
          compareAtPrice: true,
          currency: true,
          promotions: activePromotionsInclude(now),
          collections: { select: { collectionId: true } },
          images: {
            select: { color: true, mediaAsset: { select: { url: true } } },
            orderBy: { position: "asc" },
          },
        },
      },
    },
  });
  const byId = new Map(variants.map((variant) => [variant.id, variant]));

  const lines: QuoteLine[] = [];
  /** Targeting facts per line for discount codes (kept out of the client-facing line). */
  const targeting = new Map<QuoteLine, { collectionIds: string[]; onSale: boolean }>();
  for (const requested of input.lines) {
    const variant = byId.get(requested.variantId);
    if (!variant) continue; // deleted variants silently drop out of carts
    const { product } = variant;
    const unit = resolveUnitPrice({
      basePrice: product.basePrice,
      compareAtPrice: product.compareAtPrice,
      variantPrice: variant.price,
      variantCompareAtPrice: variant.compareAtPrice,
      campaigns: toCampaignRules(product.promotions),
    });
    const held = input.heldQuantities?.get(variant.id) ?? 0;
    const available = Math.max(0, variant.stock - variant.reservedStock + held);
    const sellable = variant.isActive && product.isActive && product.status === "PUBLISHED";
    const issue: QuoteLineIssue | null = !sellable
      ? "UNAVAILABLE"
      : product.currency !== input.currency
        ? "CURRENCY_MISMATCH"
        : requested.quantity > available
          ? "INSUFFICIENT_STOCK"
          : null;
    const image =
      product.images.find((candidate) => candidate.color === variant.color) ?? product.images[0];

    const line: QuoteLine = {
      variantId: variant.id,
      productId: product.id,
      productName: product.name,
      productSlug: product.slug,
      variantTitle: `${variant.color} / ${variant.size}`,
      sku: variant.sku,
      size: variant.size,
      color: variant.color,
      imageUrl: image?.mediaAsset.url ?? null,
      unitPrice: unit.price,
      compareAtPrice: unit.compareAtPrice,
      quantity: requested.quantity,
      available,
      lineSubtotal: 0,
      lineDiscount: 0,
      lineTotal: 0,
      issue,
    };
    lines.push(line);
    targeting.set(line, {
      collectionIds: product.collections.map((entry) => entry.collectionId),
      onSale: unit.compareAtPrice !== null,
    });
  }

  // Only purchasable lines count towards totals.
  const billable = lines.filter((line) => line.issue === null);
  const subtotal = billable.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const pricedLines = billable.map((line) => ({
    unitPrice: line.unitPrice,
    quantity: line.quantity,
    productId: line.productId,
    collectionIds: targeting.get(line)?.collectionIds ?? [],
    onSale: targeting.get(line)?.onSale ?? false,
  }));

  let discount: Quote["discount"] = null;
  let discountRule = null;
  if (input.discountCode) {
    const check = await checkDiscountCode(
      input.discountCode,
      {
        subtotal,
        currency: input.currency,
        email: input.email,
        now,
        lines: pricedLines.map((line) => ({
          ...line,
          lineSubtotal: line.unitPrice * line.quantity,
        })),
      },
      db,
    );
    if (check.ok) {
      discountRule = check.rule;
      // Amount is filled in from the computed totals below.
      discount = {
        status: "applied",
        id: check.discount.id,
        code: check.discount.code,
        amount: 0,
        freeShipping: false,
        firstOrderPending: check.firstOrderPending,
      };
    } else {
      discount = {
        status: "rejected",
        code: input.discountCode.trim().toUpperCase(),
        reason: check.reason,
        message: DISCOUNT_REJECTION_MESSAGES[check.reason],
      };
    }
  }

  const shippingMethods = shippingMethodsFor(shipping.methods, input.destination);
  const shippingMethod =
    shippingMethods.find((method) => method.code === input.shippingMethodCode) ??
    shippingMethods[0] ??
    null;
  const taxRateBps = taxRateFor(tax, input.destination);

  const totals = calculateTotals({
    currency: input.currency,
    lines: pricedLines,
    discount: discountRule,
    shippingMethod: billable.length > 0 ? shippingMethod : null,
    freeShippingThreshold: shipping.freeShippingThreshold,
    freeShippingMethodCode: shipping.freeShippingMethodCode,
    tax: { enabled: tax.enabled, rateBps: taxRateBps, applyToShipping: tax.applyToShipping },
  });

  billable.forEach((line, index) => {
    line.lineSubtotal = totals.lineSubtotals[index] ?? 0;
    line.lineDiscount = totals.lineDiscounts[index] ?? 0;
    line.lineTotal = line.lineSubtotal - line.lineDiscount;
  });

  if (discount?.status === "applied" && totals.discount?.ok) {
    discount = {
      ...discount,
      amount: totals.discount.amount,
      freeShipping: totals.discount.freeShipping,
    };
  }

  return {
    currency: input.currency,
    lines,
    totals,
    discount,
    shippingMethod,
    shippingMethods,
    freeShippingThreshold: shipping.freeShippingThreshold,
    freeShippingMethodCode: shipping.freeShippingMethodCode,
    taxLabel: tax.label,
    taxRateBps,
    taxIsEstimate: tax.enabled && !input.destination,
    isPurchasable: lines.length > 0 && lines.every((line) => line.issue === null),
  };
}

// -----------------------------------------------------------------------------
// Order creation
// -----------------------------------------------------------------------------

export type CreatedOrder = {
  id: string;
  orderNumber: number;
  publicToken: string;
  total: number;
  currency: string;
  created: boolean;
};

/**
 * Turns a cart into a PENDING order inside one transaction:
 * re-prices from the database, claims the discount, snapshots every line,
 * reserves stock, and records history. Idempotent on `idempotencyKey`: a
 * retried request (double click, network retry) returns the original order.
 */
export async function createOrderFromCart(
  rawInput: CreateOrderInput,
  { now = new Date(), db = prisma }: { now?: Date; db?: typeof prisma } = {},
): Promise<CreatedOrder> {
  const input = createOrderSchema.parse(rawInput);

  const existing = await findOrderByIdempotencyKey(input.idempotencyKey, db);
  if (existing) return replay(existing);

  try {
    return await db.$transaction(
      async (tx) => {
        const { shipping, checkout, payments } = await getSettings(
          ["shipping", "checkout", "payments"] as const,
          tx,
        );
        if (!isShippableCountry(shipping, input.shippingAddress.country)) {
          throw new DomainError("VALIDATION", "We don't ship to that country yet", {
            field: "shippingAddress.country",
          });
        }
        if (input.paymentProvider && !payments.providers.includes(input.paymentProvider)) {
          throw new DomainError("VALIDATION", "That payment method isn't available", {
            field: "paymentProvider",
          });
        }

        const cart = await tx.cart.findUnique({
          where: { token: input.cartToken },
          include: { items: { orderBy: { createdAt: "asc" } } },
        });
        if (!cart || cart.status !== "ACTIVE") throw new DomainError("NOT_FOUND", "Cart not found");
        if (cart.items.length === 0) throw new DomainError("VALIDATION", "Your bag is empty");

        // A cart can back only one open checkout: replace a previous pending attempt.
        await cancelPendingOrderForCart(tx, cart.id);

        const quote = await buildQuote(
          {
            lines: cart.items.map((item) => ({
              variantId: item.variantId,
              quantity: item.quantity,
            })),
            currency: cart.currency,
            discountCode: cart.discountCode,
            email: input.email,
            shippingMethodCode: input.shippingMethodCode,
            destination: {
              country: input.shippingAddress.country,
              region: input.shippingAddress.region,
            },
          },
          { now, db: tx },
        );
        if (!quote.isPurchasable) {
          throw new DomainError("OUT_OF_STOCK", "Some items in your bag are no longer available", {
            lines: quote.lines
              .filter((line) => line.issue)
              .map((line) => ({ variantId: line.variantId, issue: line.issue })),
          });
        }
        if (quote.discount?.status === "rejected") {
          throw new DomainError("INVALID_DISCOUNT", quote.discount.message, {
            reason: quote.discount.reason,
          });
        }
        if (!quote.shippingMethod || quote.shippingMethod.code !== input.shippingMethodCode) {
          throw new DomainError("VALIDATION", "Choose a valid shipping method", {
            field: "shippingMethodCode",
          });
        }

        const customer = await upsertCustomerByEmail(
          {
            email: input.email,
            firstName: input.shippingAddress.firstName,
            lastName: input.shippingAddress.lastName,
            phone: input.phone ?? input.shippingAddress.phone,
            acceptsMarketing: input.acceptsMarketing,
          },
          tx,
        );

        if (quote.discount?.status === "applied") {
          const claimed = await claimDiscountUsage(tx, quote.discount.id);
          if (!claimed) {
            throw new DomainError(
              "INVALID_DISCOUNT",
              DISCOUNT_REJECTION_MESSAGES.USAGE_LIMIT_REACHED,
              {
                reason: "USAGE_LIMIT_REACHED",
              },
            );
          }
        }

        const expiresAt = new Date(now.getTime() + checkout.reservationMinutes * 60_000);
        const { totals } = quote;
        const order = await tx.order.create({
          data: {
            publicToken: generateToken(24),
            idempotencyKey: input.idempotencyKey,
            cartId: cart.id,
            customerId: customer.id,
            email: input.email,
            phone: input.phone ?? input.shippingAddress.phone ?? null,
            paymentProvider: input.paymentProvider ?? null,
            currency: quote.currency,
            subtotal: totals.subtotal,
            discountTotal: totals.discountTotal,
            shippingTotal: totals.shippingTotal,
            taxTotal: totals.taxTotal,
            total: totals.total,
            discountCode: quote.discount?.status === "applied" ? quote.discount.code : null,
            shippingMethodCode: quote.shippingMethod.code,
            shippingMethodName: quote.shippingMethod.name,
            taxRateBps: quote.taxRateBps,
            customerNote: input.customerNote,
            placedAt: now,
            expiresAt,
            items: {
              create: quote.lines.map((line) => ({
                productId: line.productId,
                variantId: line.variantId,
                productName: line.productName,
                productSlug: line.productSlug,
                variantTitle: line.variantTitle,
                sku: line.sku,
                size: line.size,
                color: line.color,
                imageUrl: line.imageUrl,
                unitPrice: line.unitPrice,
                compareAtPrice: line.compareAtPrice,
                quantity: line.quantity,
                lineSubtotal: line.lineSubtotal,
                discountTotal: line.lineDiscount,
                lineTotal: line.lineTotal,
              })),
            },
            addresses: {
              create: [
                { type: "SHIPPING", ...input.shippingAddress },
                { type: "BILLING", ...(input.billingAddress ?? input.shippingAddress) },
              ],
            },
            statusHistory: {
              create: {
                kind: "ORDER",
                toStatus: "PENDING",
                actorType: "CUSTOMER",
                note: "Checkout started",
              },
            },
          },
          select: { id: true, orderNumber: true, publicToken: true, total: true, currency: true },
        });

        if (quote.discount?.status === "applied") {
          await tx.discountRedemption.create({
            data: {
              discountId: quote.discount.id,
              orderId: order.id,
              customerId: customer.id,
              email: input.email,
              amount: totals.discountTotal,
            },
          });
        }

        await reserveStock(tx, {
          orderId: order.id,
          lines: quote.lines.map((line) => ({
            variantId: line.variantId,
            quantity: line.quantity,
          })),
          expiresAt,
        });

        await tx.cart.update({ where: { id: cart.id }, data: { email: input.email } });
        return { ...order, created: true };
      },
      { timeout: 15_000 },
    );
  } catch (error) {
    // Two identical requests raced: the loser returns the winner's order.
    if (isUniqueConstraintError(error)) {
      const winner = await findOrderByIdempotencyKey(input.idempotencyKey, db);
      if (winner) return replay(winner);
    }
    throw error;
  }
}

async function findOrderByIdempotencyKey(idempotencyKey: string, db: DbClient) {
  return db.order.findUnique({
    where: { idempotencyKey },
    select: {
      id: true,
      orderNumber: true,
      publicToken: true,
      total: true,
      currency: true,
      status: true,
    },
  });
}

/**
 * A retried attempt returns its original order while that order is still
 * open. Once it has ended (expired, cancelled, superseded) the attempt can't
 * be replayed; the shopper submits again with a fresh attempt id.
 */
function replay(order: NonNullable<Awaited<ReturnType<typeof findOrderByIdempotencyKey>>>) {
  if (order.status !== "PENDING" && order.status !== "CONFIRMED") {
    throw new DomainError("CONFLICT", "This checkout attempt has ended. Please try again.", {
      reason: "ATTEMPT_CLOSED",
    });
  }
  const { status: _status, ...rest } = order;
  return { ...rest, created: false };
}

/** Cancels an unpaid order previously started from this cart and frees its holds. */
async function cancelPendingOrderForCart(tx: TransactionClient, cartId: string) {
  const previous = await tx.order.findUnique({
    where: { cartId },
    select: { id: true, status: true },
  });
  if (!previous) return;
  if (previous.status === "PENDING") {
    await releaseOrderReservations(tx, previous.id, "RELEASED");
    await releaseDiscountUsage(tx, previous.id);
    await tx.order.update({
      where: { id: previous.id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelReason: "Superseded by a new checkout attempt",
        statusHistory: {
          create: {
            kind: "ORDER",
            fromStatus: "PENDING",
            toStatus: "CANCELLED",
            actorType: "SYSTEM",
            note: "Superseded by a new checkout attempt",
          },
        },
      },
    });
  }
  // Detach so the unique cartId can point at the new order.
  await tx.order.update({ where: { id: previous.id }, data: { cartId: null } });
}
