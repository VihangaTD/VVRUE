import "server-only";

import type { Destination } from "@/lib/checkout/rules";
import { clampQuantity } from "@/lib/catalog/variants";
import type { DbClient } from "@/lib/db/types";
import { prisma } from "@/lib/db/prisma";
import { getActiveCart, priceCart } from "@/lib/services/cart";
import type { Quote, QuoteLineIssue } from "@/lib/services/checkout";
import { getSetting, getSettings } from "@/lib/services/settings";

export type CartSnapshotLine = {
  id: string;
  variantId: string;
  name: string;
  href: string;
  variantTitle: string;
  sku: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  /** Unit price × quantity (after automatic sales, before any code). */
  lineTotal: number;
  /** This line's share of the discount code (0 when none applies to it). */
  codeDiscount: number;
  /** Highest quantity the line can be set to right now. */
  maxQuantity: number;
  issue: QuoteLineIssue | null;
};

export type SummaryShippingMethod = {
  code: string;
  name: string;
  description: string | null;
  /** List price of the method. */
  price: number;
  minDays: number;
  maxDays: number;
  /** True when this method costs nothing for the current bag (threshold or code). */
  isFree: boolean;
};

/**
 * Client-safe view of a server quote. Every amount comes from the quote
 * engine; the browser only displays it.
 */
export type CartSnapshot = {
  itemCount: number;
  lines: CartSnapshotLine[];
  currency: string;
  subtotal: number;
  discount:
    | {
        status: "applied";
        code: string;
        amount: number;
        freeShipping: boolean;
        /** First-order code: confirmed against the email when the order is placed. */
        firstOrderPending: boolean;
      }
    | { status: "rejected"; code: string; message: string }
    | null;
  discountTotal: number;
  shippingMethods: SummaryShippingMethod[];
  /** Selected (or default) method; null for an empty bag or an unshippable destination. */
  shippingMethodCode: string | null;
  shippingTotal: number;
  freeShippingThreshold: number | null;
  /** Amount left to unlock free shipping; null when free shipping isn't offered here. */
  freeShippingRemaining: number | null;
  taxLabel: string;
  taxTotal: number;
  /** True until a shipping address is known. */
  taxIsEstimate: boolean;
  total: number;
  /** True when every line can be bought as-is. */
  isPurchasable: boolean;
};

export async function emptySnapshot(db: DbClient = prisma): Promise<CartSnapshot> {
  const { shipping, tax } = await getSettings(["shipping", "tax"] as const, db);
  return {
    itemCount: 0,
    lines: [],
    currency: shipping.currency,
    subtotal: 0,
    discount: null,
    discountTotal: 0,
    shippingMethods: [],
    shippingMethodCode: null,
    shippingTotal: 0,
    freeShippingThreshold: shipping.freeShippingThreshold,
    freeShippingRemaining: shipping.freeShippingThreshold,
    taxLabel: tax.label,
    taxTotal: 0,
    taxIsEstimate: tax.enabled,
    total: 0,
    isPurchasable: false,
  };
}

export function summarizeQuote(quote: Quote, maxQuantityPerLine: number): CartSnapshot {
  const lines: CartSnapshotLine[] = quote.lines.map((line) => ({
    id: line.variantId,
    variantId: line.variantId,
    name: line.productName,
    href: `/products/${line.productSlug}`,
    variantTitle: line.variantTitle,
    sku: line.sku,
    imageUrl: line.imageUrl,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    compareAtPrice: line.compareAtPrice,
    lineTotal: line.unitPrice * line.quantity,
    codeDiscount: line.issue ? 0 : line.lineDiscount,
    maxQuantity:
      line.issue === "UNAVAILABLE"
        ? 0
        : clampQuantity(Number.MAX_SAFE_INTEGER, line.available, maxQuantityPerLine),
    issue: line.issue,
  }));

  const { totals } = quote;
  const discountedSubtotal = totals.subtotal - totals.discountTotal;
  const freeByCode = quote.discount?.status === "applied" && quote.discount.freeShipping;
  const freeByThreshold =
    quote.freeShippingThreshold !== null && discountedSubtotal >= quote.freeShippingThreshold;
  const offersFreeMethod = quote.shippingMethods.some(
    (method) => method.code === quote.freeShippingMethodCode,
  );

  return {
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    lines,
    currency: quote.currency,
    subtotal: totals.subtotal,
    discount:
      quote.discount?.status === "applied"
        ? {
            status: "applied",
            code: quote.discount.code,
            amount: quote.discount.amount,
            freeShipping: quote.discount.freeShipping,
            firstOrderPending: quote.discount.firstOrderPending,
          }
        : quote.discount?.status === "rejected"
          ? { status: "rejected", code: quote.discount.code, message: quote.discount.message }
          : null,
    discountTotal: totals.discountTotal,
    shippingMethods: quote.shippingMethods.map((method) => ({
      code: method.code,
      name: method.name,
      description: method.description ?? null,
      price: method.price,
      minDays: method.minDays,
      maxDays: method.maxDays,
      isFree: method.code === quote.freeShippingMethodCode && (freeByCode || freeByThreshold),
    })),
    shippingMethodCode: lines.length > 0 ? (quote.shippingMethod?.code ?? null) : null,
    shippingTotal: totals.shippingTotal,
    freeShippingThreshold: quote.freeShippingThreshold,
    freeShippingRemaining:
      quote.freeShippingThreshold !== null && offersFreeMethod
        ? Math.max(0, quote.freeShippingThreshold - discountedSubtotal)
        : null,
    taxLabel: quote.taxLabel,
    taxTotal: totals.taxTotal,
    taxIsEstimate: quote.taxIsEstimate,
    total: totals.total,
    isPurchasable: quote.isPurchasable,
  };
}

/**
 * Prices a cart entirely on the server via the same quote used at checkout.
 * Lines that can no longer be bought (archived, sold out, short on stock)
 * are flagged instead of silently dropped.
 */
export async function getCartSnapshot(
  token: string | null | undefined,
  options: { destination?: Destination | null; shippingMethodCode?: string; email?: string } = {},
  db: DbClient = prisma,
): Promise<CartSnapshot> {
  const cart = await getActiveCart(token, db);
  if (!cart || cart.items.length === 0) return emptySnapshot(db);

  const [quote, checkout] = await Promise.all([
    priceCart(cart, db, options),
    getSetting("checkout", db),
  ]);
  return summarizeQuote(quote, checkout.maxQuantityPerLine);
}
