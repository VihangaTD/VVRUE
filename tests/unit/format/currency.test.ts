import { describe, expect, it } from "vitest";

import {
  formatPrice,
  formatPriceRange,
  fromMinorUnits,
  getCurrencyExponent,
  getDiscountPercent,
  toMinorUnits,
} from "@/lib/format/currency";

describe("currency exponents", () => {
  it("knows minor units per currency", () => {
    expect(getCurrencyExponent("USD")).toBe(2);
    expect(getCurrencyExponent("JPY")).toBe(0);
    expect(getCurrencyExponent("KWD")).toBe(3);
  });
});

describe("toMinorUnits / fromMinorUnits", () => {
  it("round-trips without floating point drift", () => {
    expect(toMinorUnits(19.99, "USD")).toBe(1999);
    expect(toMinorUnits(0.1 + 0.2, "USD")).toBe(30);
    expect(fromMinorUnits(1999, "USD")).toBe(19.99);
    expect(toMinorUnits(1500, "JPY")).toBe(1500);
  });

  it("rejects invalid amounts", () => {
    expect(() => toMinorUnits(Number.NaN, "USD")).toThrow(RangeError);
    expect(() => fromMinorUnits(19.5, "USD")).toThrow(RangeError);
  });
});

describe("formatPrice", () => {
  it("formats minor units as localized currency", () => {
    expect(formatPrice(4500, "USD")).toBe("$45.00");
    expect(formatPrice(4599, "USD")).toBe("$45.99");
    expect(formatPrice(1500, "JPY")).toBe("¥1,500");
    // de-DE separates the symbol with a no-break space.
    expect(formatPrice(4500, "EUR", { locale: "de-DE" })).toBe("45,00 €");
  });

  it("can hide zero cents on whole amounts", () => {
    expect(formatPrice(4500, "USD", { compactWholeAmounts: true })).toBe("$45");
    expect(formatPrice(4550, "USD", { compactWholeAmounts: true })).toBe("$45.50");
  });

  it("formats ranges", () => {
    expect(formatPriceRange(4500, 4500, "USD")).toBe("$45.00");
    expect(formatPriceRange(4500, 6500, "USD")).toBe("$45.00 – $65.00");
  });
});

describe("getDiscountPercent", () => {
  it("computes rounded savings", () => {
    expect(getDiscountPercent(8000, 6000)).toBe(25);
    expect(getDiscountPercent(6000, 6000)).toBe(0);
    expect(getDiscountPercent(0, 100)).toBe(0);
    expect(getDiscountPercent(5000, 6000)).toBe(0);
  });
});
