import { describe, expect, it } from "vitest";

import {
  allocateDiscount,
  calculateTotals,
  computeDiscount,
  resolveUnitPrice,
  type CampaignRule,
  type TotalsInput,
} from "@/lib/pricing";

const campaign = (overrides: Partial<CampaignRule> = {}): CampaignRule => ({
  campaignId: "c1",
  type: "PERCENTAGE",
  value: 20,
  priority: 0,
  overridePrice: null,
  ...overrides,
});

describe("resolveUnitPrice", () => {
  it("uses the product base price by default", () => {
    expect(resolveUnitPrice({ basePrice: 4800, compareAtPrice: null })).toEqual({
      price: 4800,
      compareAtPrice: null,
      campaignId: null,
    });
  });

  it("prefers variant overrides", () => {
    const result = resolveUnitPrice({
      basePrice: 3800,
      compareAtPrice: null,
      variantPrice: 4200,
    });
    expect(result.price).toBe(4200);
  });

  it("shows compare-at only when it is above the selling price", () => {
    expect(resolveUnitPrice({ basePrice: 5200, compareAtPrice: 6500 }).compareAtPrice).toBe(6500);
    expect(resolveUnitPrice({ basePrice: 5200, compareAtPrice: 5000 }).compareAtPrice).toBeNull();
  });

  it("applies the best campaign within the top priority", () => {
    const result = resolveUnitPrice({
      basePrice: 5000,
      compareAtPrice: null,
      campaigns: [
        campaign({ campaignId: "low", priority: 0, value: 50 }),
        campaign({ campaignId: "a", priority: 5, value: 10 }),
        campaign({ campaignId: "b", priority: 5, type: "FIXED_AMOUNT", value: 1000 }),
      ],
    });
    expect(result).toEqual({ price: 4000, compareAtPrice: 5000, campaignId: "b" });
  });

  it("honours fixed override prices and never goes negative", () => {
    expect(
      resolveUnitPrice({
        basePrice: 5000,
        compareAtPrice: null,
        campaigns: [campaign({ overridePrice: 3500 })],
      }).price,
    ).toBe(3500);
    expect(
      resolveUnitPrice({
        basePrice: 500,
        compareAtPrice: null,
        campaigns: [campaign({ type: "FIXED_AMOUNT", value: 900 })],
      }).price,
    ).toBe(0);
  });
});

describe("computeDiscount", () => {
  const base = { code: "X", currency: null, minimumSubtotal: null } as const;

  it("computes percentage, fixed, and free-shipping codes", () => {
    expect(computeDiscount({ ...base, type: "PERCENTAGE", value: 10 }, 9999, "USD")).toEqual({
      ok: true,
      amount: 1000,
      freeShipping: false,
    });
    expect(
      computeDiscount({ ...base, type: "FIXED_AMOUNT", value: 1500, currency: "USD" }, 1000, "USD"),
    ).toEqual({ ok: true, amount: 1000, freeShipping: false });
    expect(computeDiscount({ ...base, type: "FREE_SHIPPING", value: 0 }, 1000, "USD")).toEqual({
      ok: true,
      amount: 0,
      freeShipping: true,
    });
  });

  it("enforces minimum subtotal and currency", () => {
    expect(
      computeDiscount(
        { ...base, type: "PERCENTAGE", value: 10, minimumSubtotal: 5000 },
        4999,
        "USD",
      ),
    ).toMatchObject({ ok: false, reason: "MINIMUM_NOT_MET" });
    expect(
      computeDiscount({ ...base, type: "FIXED_AMOUNT", value: 1500, currency: "EUR" }, 9000, "USD"),
    ).toMatchObject({ ok: false, reason: "CURRENCY_MISMATCH" });
  });
});

describe("allocateDiscount", () => {
  it("always sums to the discount and never exceeds a line", () => {
    const cases: Array<[number[], number]> = [
      [[4800, 9800, 5200], 1000],
      [[1, 1, 1], 2],
      [[3333, 3333, 3334], 1001],
      [[500], 800],
    ];
    for (const [lines, discount] of cases) {
      const shares = allocateDiscount(lines, discount);
      const total = lines.reduce((a, b) => a + b, 0);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(Math.min(discount, total));
      shares.forEach((share, index) => expect(share).toBeLessThanOrEqual(lines[index] ?? 0));
    }
  });

  it("returns zeros when there is nothing to allocate", () => {
    expect(allocateDiscount([100, 200], 0)).toEqual([0, 0]);
  });
});

describe("calculateTotals", () => {
  const input = (overrides: Partial<TotalsInput> = {}): TotalsInput => ({
    currency: "USD",
    lines: [
      { unitPrice: 4800, quantity: 2 },
      { unitPrice: 9800, quantity: 1 },
    ],
    discount: null,
    shippingMethod: { code: "standard", name: "Standard", price: 800 },
    freeShippingThreshold: 25_000,
    freeShippingMethodCode: "standard",
    tax: { enabled: false, rateBps: 0, applyToShipping: false },
    ...overrides,
  });

  it("adds shipping below the free threshold", () => {
    const totals = calculateTotals(input());
    expect(totals).toMatchObject({
      subtotal: 19_400,
      discountTotal: 0,
      shippingTotal: 800,
      taxTotal: 0,
      total: 20_200,
      freeShipping: false,
    });
  });

  it("waives shipping at the threshold (measured after discount)", () => {
    expect(calculateTotals(input({ freeShippingThreshold: 19_400 })).shippingTotal).toBe(0);
    const discounted = calculateTotals(
      input({
        freeShippingThreshold: 19_400,
        discount: {
          code: "TEN",
          type: "PERCENTAGE",
          value: 10,
          currency: null,
          minimumSubtotal: null,
        },
      }),
    );
    expect(discounted.discountTotal).toBe(1940);
    expect(discounted.shippingTotal).toBe(800);
  });

  it("only waives the designated free-shipping method", () => {
    const totals = calculateTotals(
      input({
        shippingMethod: { code: "express", name: "Express", price: 2000 },
        discount: {
          code: "SHIP",
          type: "FREE_SHIPPING",
          value: 0,
          currency: null,
          minimumSubtotal: null,
        },
      }),
    );
    expect(totals.shippingTotal).toBe(2000);
  });

  it("computes exclusive tax on the discounted subtotal and optionally shipping", () => {
    const tax = { enabled: true, rateBps: 825, applyToShipping: true };
    const totals = calculateTotals(input({ tax }));
    // (19400 + 800) * 8.25% = 1666.5 -> 1667
    expect(totals.taxTotal).toBe(1667);
    expect(totals.total).toBe(19_400 + 800 + 1667);
  });

  it("keeps total = subtotal - discount + shipping + tax", () => {
    const totals = calculateTotals(
      input({
        discount: {
          code: "F",
          type: "FIXED_AMOUNT",
          value: 1500,
          currency: "USD",
          minimumSubtotal: null,
        },
        tax: { enabled: true, rateBps: 700, applyToShipping: false },
      }),
    );
    expect(totals.total).toBe(
      totals.subtotal - totals.discountTotal + totals.shippingTotal + totals.taxTotal,
    );
    expect(totals.lineDiscounts.reduce((a, b) => a + b, 0)).toBe(totals.discountTotal);
  });

  it("rejects invalid lines", () => {
    expect(() => calculateTotals(input({ lines: [{ unitPrice: 10.5, quantity: 1 }] }))).toThrow(
      RangeError,
    );
    expect(() => calculateTotals(input({ lines: [{ unitPrice: 100, quantity: 0 }] }))).toThrow(
      RangeError,
    );
  });
});
