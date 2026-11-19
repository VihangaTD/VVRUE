/**
 * Pure pricing engine. Every storefront price, cart total, and order total is
 * computed here on the server from database values. Nothing in this module
 * trusts client input, and every amount is an integer in minor units.
 */
import type { DiscountScope, DiscountType, PromotionType } from "@/lib/generated/prisma/enums";

// -----------------------------------------------------------------------------
// Unit prices
// -----------------------------------------------------------------------------

export type CampaignRule = {
  campaignId: string;
  type: PromotionType;
  value: number;
  priority: number;
  /** Fixed sale price from ProductPromotion.overridePrice. */
  overridePrice: number | null;
};

export type UnitPriceInput = {
  basePrice: number;
  compareAtPrice: number | null;
  variantPrice?: number | null;
  variantCompareAtPrice?: number | null;
  /** Campaigns already filtered to those active right now for this product. */
  campaigns?: readonly CampaignRule[];
};

export type UnitPrice = {
  /** What the customer pays per unit. */
  price: number;
  /** Reference price to strike through, or null when not on sale. */
  compareAtPrice: number | null;
  /** Campaign that produced the price, if any. */
  campaignId: string | null;
};

export function applyCampaign(price: number, rule: CampaignRule): number {
  if (rule.overridePrice !== null) return Math.min(price, rule.overridePrice);
  if (rule.type === "PERCENTAGE") {
    return Math.max(0, price - Math.round((price * rule.value) / 100));
  }
  return Math.max(0, price - rule.value);
}

/**
 * Resolves the selling price of one unit: variant override → product base,
 * then the best active campaign (highest priority, then lowest price).
 */
export function resolveUnitPrice(input: UnitPriceInput): UnitPrice {
  const listPrice = input.variantPrice ?? input.basePrice;
  const listCompareAt = input.variantCompareAtPrice ?? input.compareAtPrice;

  let price = listPrice;
  let campaignId: string | null = null;

  const campaigns = [...(input.campaigns ?? [])].sort((a, b) => b.priority - a.priority);
  const topPriority = campaigns[0]?.priority;
  for (const rule of campaigns.filter((campaign) => campaign.priority === topPriority)) {
    const candidate = applyCampaign(listPrice, rule);
    if (candidate < price) {
      price = candidate;
      campaignId = rule.campaignId;
    }
  }

  // Strike through the highest reference price that is actually above the selling price.
  const reference = Math.max(listCompareAt ?? 0, campaignId ? listPrice : 0);
  return { price, compareAtPrice: reference > price ? reference : null, campaignId };
}

// -----------------------------------------------------------------------------
// Discount codes
// -----------------------------------------------------------------------------

/** Which lines a code may reduce. Omitted means the whole order. */
export type DiscountTargets = {
  appliesTo: DiscountScope;
  productIds: readonly string[];
  collectionIds: readonly string[];
  /** Lines already reduced (sale or compare-at) neither qualify nor get the code. */
  excludeSaleItems: boolean;
};

export type DiscountRule = {
  code: string;
  type: DiscountType;
  value: number;
  currency: string | null;
  minimumSubtotal: number | null;
  /** Upper limit on the code's total reduction. */
  maxAmount?: number | null;
  targets?: DiscountTargets;
};

/** What a line needs to say for targeting: its product, collections, and sale state. */
export type DiscountableLine = {
  productId?: string;
  collectionIds?: readonly string[];
  /** True when the unit price is already reduced (sale or compare-at). */
  onSale?: boolean;
};

export type DiscountRejectionReason = "MINIMUM_NOT_MET" | "CURRENCY_MISMATCH" | "NOT_APPLICABLE";

export type DiscountOutcome =
  | { ok: true; amount: number; freeShipping: boolean }
  | { ok: false; reason: DiscountRejectionReason; minimumSubtotal?: number };

export function isLineDiscountable(targets: DiscountTargets | undefined, line: DiscountableLine) {
  if (!targets) return true;
  if (targets.excludeSaleItems && line.onSale) return false;
  switch (targets.appliesTo) {
    case "ORDER":
      return true;
    case "PRODUCTS":
      return line.productId !== undefined && targets.productIds.includes(line.productId);
    case "COLLECTIONS":
      return (line.collectionIds ?? []).some((id) => targets.collectionIds.includes(id));
  }
}

/**
 * Computes a code's value (minor units). The minimum spend is checked against
 * the whole merchandise subtotal; the reduction applies to `eligibleSubtotal`
 * (the lines the code targets) and is capped by `maxAmount`.
 */
export function computeDiscount(
  rule: DiscountRule,
  subtotal: number,
  currency: string,
  eligibleSubtotal: number = subtotal,
): DiscountOutcome {
  if (rule.minimumSubtotal !== null && subtotal < rule.minimumSubtotal) {
    return { ok: false, reason: "MINIMUM_NOT_MET", minimumSubtotal: rule.minimumSubtotal };
  }
  if (eligibleSubtotal <= 0) return { ok: false, reason: "NOT_APPLICABLE" };
  const cap = (amount: number) =>
    Math.min(amount, eligibleSubtotal, rule.maxAmount ?? Number.POSITIVE_INFINITY);
  switch (rule.type) {
    case "PERCENTAGE":
      return {
        ok: true,
        amount: cap(Math.round((eligibleSubtotal * rule.value) / 100)),
        freeShipping: false,
      };
    case "FIXED_AMOUNT":
      if (rule.currency !== currency) return { ok: false, reason: "CURRENCY_MISMATCH" };
      return { ok: true, amount: cap(rule.value), freeShipping: false };
    case "FREE_SHIPPING":
      return { ok: true, amount: 0, freeShipping: true };
  }
}

/**
 * Splits an order-level discount across lines proportionally to their
 * subtotals. Rounding remainders go to the largest lines so the parts always
 * add up exactly to `discount`.
 */
export function allocateDiscount(lineSubtotals: readonly number[], discount: number): number[] {
  const total = lineSubtotals.reduce((sum, value) => sum + value, 0);
  if (discount <= 0 || total <= 0) return lineSubtotals.map(() => 0);
  const capped = Math.min(discount, total);

  const shares = lineSubtotals.map((subtotal) => Math.floor((subtotal * capped) / total));
  let remainder = capped - shares.reduce((sum, value) => sum + value, 0);

  const order = lineSubtotals
    .map((subtotal, index) => ({ subtotal, index }))
    .sort((a, b) => b.subtotal - a.subtotal || a.index - b.index);
  for (let i = 0; remainder > 0; i = (i + 1) % order.length) {
    const entry = order[i];
    if (!entry) break;
    if ((shares[entry.index] ?? 0) < entry.subtotal) {
      shares[entry.index] = (shares[entry.index] ?? 0) + 1;
      remainder -= 1;
    }
  }
  return shares;
}

// -----------------------------------------------------------------------------
// Order totals
// -----------------------------------------------------------------------------

export type ShippingMethod = {
  code: string;
  name: string;
  price: number;
};

export type TotalsInput = {
  currency: string;
  lines: ReadonlyArray<{ unitPrice: number; quantity: number } & DiscountableLine>;
  discount: DiscountRule | null;
  shippingMethod: ShippingMethod | null;
  freeShippingThreshold: number | null;
  freeShippingMethodCode: string;
  tax: { enabled: boolean; rateBps: number; applyToShipping: boolean };
};

export type Totals = {
  currency: string;
  lineSubtotals: number[];
  lineDiscounts: number[];
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  total: number;
  discount: DiscountOutcome | null;
  /** True when shipping was waived by threshold or code. */
  freeShipping: boolean;
};

/** Computes every total for a cart/order. Tax is exclusive and rounded half-up. */
export function calculateTotals(input: TotalsInput): Totals {
  for (const line of input.lines) {
    if (!Number.isSafeInteger(line.unitPrice) || line.unitPrice < 0) {
      throw new RangeError(`Invalid unit price ${line.unitPrice}`);
    }
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw new RangeError(`Invalid quantity ${line.quantity}`);
    }
  }

  const lineSubtotals = input.lines.map((line) => line.unitPrice * line.quantity);
  const subtotal = lineSubtotals.reduce((sum, value) => sum + value, 0);

  // Only lines the code targets share its value.
  const eligibleSubtotals = input.lines.map((line, index) =>
    input.discount && isLineDiscountable(input.discount.targets, line)
      ? (lineSubtotals[index] ?? 0)
      : 0,
  );
  const eligibleSubtotal = eligibleSubtotals.reduce((sum, value) => sum + value, 0);

  const discount = input.discount
    ? computeDiscount(input.discount, subtotal, input.currency, eligibleSubtotal)
    : null;
  const discountTotal = discount?.ok ? discount.amount : 0;
  const lineDiscounts = allocateDiscount(eligibleSubtotals, discountTotal);
  const discountedSubtotal = subtotal - discountTotal;

  const method = input.shippingMethod;
  const qualifiesForFree =
    method !== null &&
    method.code === input.freeShippingMethodCode &&
    ((discount?.ok === true && discount.freeShipping) ||
      (input.freeShippingThreshold !== null && discountedSubtotal >= input.freeShippingThreshold));
  const shippingTotal = method === null || qualifiesForFree ? 0 : method.price;

  const taxBase = discountedSubtotal + (input.tax.applyToShipping ? shippingTotal : 0);
  const taxTotal = input.tax.enabled ? Math.round((taxBase * input.tax.rateBps) / 10_000) : 0;

  return {
    currency: input.currency,
    lineSubtotals,
    lineDiscounts,
    subtotal,
    discountTotal,
    shippingTotal,
    taxTotal,
    total: discountedSubtotal + shippingTotal + taxTotal,
    discount,
    freeShipping: qualifiesForFree,
  };
}
