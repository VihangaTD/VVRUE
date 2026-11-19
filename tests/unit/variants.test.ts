import { describe, expect, it } from "vitest";

import {
  clampQuantity,
  cmToInches,
  colorOptions,
  inchesToCm,
  parseSelection,
  resolveVariant,
  sizeOptions,
  toClientVariant,
  type ClientVariant,
} from "@/lib/catalog/variants";

let n = 0;
const variant = (overrides: Partial<ClientVariant>): ClientVariant => ({
  id: `v${(n += 1)}`,
  sku: `SKU-${n}`,
  size: "M",
  color: "Washed Black",
  colorSlug: "washed-black",
  colorHex: "#181817",
  price: 5000,
  compareAtPrice: null,
  available: 5,
  isLowStock: false,
  ...overrides,
});

const black = { color: "Washed Black", colorSlug: "washed-black" };
const cream = { color: "Vintage Cream", colorSlug: "vintage-cream", colorHex: "#EDE5D6" };

const variants = [
  variant({ ...black, size: "L" }),
  variant({ ...black, size: "S", available: 0 }),
  variant({ ...black, size: "M", available: 2, isLowStock: true }),
  variant({ ...cream, size: "M", available: 0 }),
  variant({ ...cream, size: "XL", available: 0 }),
];
const params = (query: string) => new URLSearchParams(query);

describe("colour and size options", () => {
  it("lists colours once with aggregated stock", () => {
    expect(colorOptions(variants)).toEqual([
      { name: "Washed Black", slug: "washed-black", hex: "#181817", inStock: true },
      { name: "Vintage Cream", slug: "vintage-cream", hex: "#EDE5D6", inStock: false },
    ]);
  });

  it("lists every size in size order and marks sold-out and not-made sizes", () => {
    const options = sizeOptions(variants, "washed-black");
    expect(
      options.map((option) => [option.size, option.inStock, option.variant?.sku ?? null]),
    ).toEqual([
      ["S", false, variants[1]?.sku],
      ["M", true, variants[2]?.sku],
      ["L", true, variants[0]?.sku],
      ["XL", false, null],
    ]);
  });

  it("resolves an exact colour + size combination only", () => {
    expect(resolveVariant(variants, "washed-black", "M")).toBe(variants[2]);
    expect(resolveVariant(variants, "vintage-cream", "L")).toBeNull();
    expect(resolveVariant(variants, "washed-black", null)).toBeNull();
  });
});

describe("parseSelection", () => {
  it("reads a valid colour and size from the URL", () => {
    expect(parseSelection(params("color=vintage-cream&size=xl"), variants)).toEqual({
      colorSlug: "vintage-cream",
      size: "XL",
    });
  });

  it("falls back to the first in-stock colour for unknown colours", () => {
    const soldOutFirst = [variants[3], variants[4], variants[0]].filter(
      (item) => item !== undefined,
    );
    expect(parseSelection(params("color=neon-pink"), soldOutFirst)).toEqual({
      colorSlug: "washed-black",
      size: null,
    });
  });

  it("drops sizes that don't exist in the selected colour", () => {
    expect(parseSelection(params("color=vintage-cream&size=L"), variants).size).toBeNull();
    expect(parseSelection(params("size=<script>"), variants).size).toBeNull();
  });
});

describe("quantities and units", () => {
  it("clamps quantity between 1 and the lower of stock and the per-line limit", () => {
    expect(clampQuantity(5, 3, 10)).toBe(3);
    expect(clampQuantity(50, 100, 10)).toBe(10);
    expect(clampQuantity(0, 3, 10)).toBe(1);
    expect(clampQuantity(Number.NaN, 3, 10)).toBe(1);
    expect(clampQuantity(2, 0, 10)).toBe(1);
  });

  it("converts measurements to one decimal place", () => {
    expect(cmToInches(71)).toBe(28);
    expect(cmToInches(56.5)).toBe(22.2);
    expect(inchesToCm(28)).toBe(71.1);
  });

  it("caps exposed stock and derives the colour slug", () => {
    const client = toClientVariant(
      {
        id: "v",
        sku: "S",
        size: "M",
        color: "Faded Olive",
        colorHex: null,
        price: 1,
        compareAtPrice: null,
        available: 240,
        isLowStock: false,
      },
      10,
    );
    expect(client).toMatchObject({ available: 10, colorSlug: "faded-olive" });
  });
});
