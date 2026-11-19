// @vitest-environment node
import { describe, expect, it } from "vitest";

import { buildSku, colorCode, sanitizeSku, skuPrefixFromName } from "@/lib/catalog/sku";
import { parseCsv, toCsv } from "@/lib/inventory/csv";
import {
  productInputSchema,
  stockAdjustmentSchema,
  type ProductInput,
} from "@/lib/validations/product";

const variant = (
  overrides: Partial<ProductInput["variants"][number]> = {},
): ProductInput["variants"][number] => ({
  color: "Black",
  colorHex: "#181817",
  size: "M",
  sku: "VV-TS-BLK-M",
  price: "",
  compareAtPrice: "",
  stock: 12,
  lowStockThreshold: 3,
  isActive: true,
  ...overrides,
});

const product = (overrides: Partial<ProductInput> = {}): ProductInput => ({
  name: "Oversized Vintage T-Shirt",
  slug: "oversized-vintage-t-shirt",
  shortDescription: "Heavyweight, washed, boxy.",
  description: "A long description.",
  categoryId: "cat123",
  collectionIds: [],
  tags: ["Heavyweight", "heavyweight", "tee"],
  basePrice: "38",
  compareAtPrice: "",
  sale: null,
  fit: "OVERSIZED",
  material: "",
  fabricWeightGsm: null,
  careInstructions: "",
  washFinish: "",
  sizeGuideId: null,
  seoTitle: "",
  seoDescription: "",
  isFeatured: false,
  isNewArrival: true,
  isBestSeller: false,
  status: "DRAFT",
  variants: [
    variant(),
    variant({ size: "L", sku: "VV-TS-BLK-L", stock: 8 }),
    variant({ color: "Cream", colorHex: "#ede5d6", size: "M", sku: "VV-TS-CRM-M", stock: 5 }),
  ],
  images: [],
  ...overrides,
});

const issues = (input: ProductInput) => {
  const result = productInputSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
};

describe("SKU suggestions", () => {
  it("produces the brief's example SKUs", () => {
    expect(buildSku("VV-TS", "Black", "M")).toBe("VV-TS-BLK-M");
    expect(buildSku("VV-TS", "Black", "L")).toBe("VV-TS-BLK-L");
    expect(buildSku("VV-TS", "Cream", "M")).toBe("VV-TS-CRM-M");
  });

  it("derives colour codes and prefixes", () => {
    expect(colorCode("Washed Black")).toBe("WBLK");
    expect(colorCode("Faded Olive")).toBe("FOLV");
    expect(colorCode("Red")).toBe("RED"); // too few consonants: keep the word
    expect(skuPrefixFromName("Oversized Vintage T-Shirt")).toBe("VV-OVT");
    expect(sanitizeSku(" vv ts/blk m ")).toBe("VV-TSBLK-M");
  });
});

describe("product schema", () => {
  it("accepts the example product and converts money to minor units", () => {
    const data = productInputSchema.parse(product({ compareAtPrice: "45.5" }));
    expect(data.basePrice).toBe(3800);
    expect(data.compareAtPrice).toBe(4550);
    expect(data.tags).toEqual(["heavyweight", "tee"]);
    expect(data.variants.map((row) => [row.sku, row.stock])).toEqual([
      ["VV-TS-BLK-M", 12],
      ["VV-TS-BLK-L", 8],
      ["VV-TS-CRM-M", 5],
    ]);
  });

  it("rejects bad prices, duplicates, and impossible states", () => {
    expect(issues(product({ basePrice: "38.999" }))).toContainEqual(
      expect.stringMatching(/^basePrice: Enter an amount/),
    );
    expect(issues(product({ compareAtPrice: "30" }))).toContainEqual(
      expect.stringMatching(/^compareAtPrice: Compare-at must be higher/),
    );
    expect(issues(product({ variants: [variant(), variant({ sku: "OTHER" })] }))).toContainEqual(
      expect.stringMatching(/listed twice/),
    );
    expect(issues(product({ variants: [variant(), variant({ size: "L" })] }))).toContainEqual(
      "variants.1.sku: SKU is used by another variant",
    );
    expect(
      issues(product({ status: "PUBLISHED", variants: [variant({ isActive: false })] })),
    ).toContainEqual("status: A published product needs at least one active variant");
    expect(issues(product({ variants: [variant({ stock: -1 })] }))).toContainEqual(
      expect.stringMatching(/Stock can't be below 0/),
    );
    expect(issues(product({ variants: [variant({ sku: "bad sku!" })] }))).toContainEqual(
      expect.stringMatching(/^variants.0.sku/),
    );
    expect(issues(product({ variants: [] }))).toContainEqual(
      expect.stringMatching(/at least one variant/),
    );
  });

  it("validates sale scheduling", () => {
    const start = "2026-11-10T09:00:00.000Z";
    expect(issues(product({ sale: { price: "30", startsAt: start, endsAt: "" } }))).toEqual([]);
    expect(issues(product({ sale: { price: "40", startsAt: start, endsAt: "" } }))).toContainEqual(
      "sale.price: Sale price must be below the base price",
    );
    expect(
      issues(
        product({ sale: { price: "30", startsAt: start, endsAt: "2026-11-01T00:00:00.000Z" } }),
      ),
    ).toContainEqual("sale.endsAt: The sale must end after it starts");
  });

  it("only lets images use colours that have variants", () => {
    expect(
      issues(
        product({ images: [{ mediaAssetId: "img1", type: "FRONT", color: "Navy", alt: "Front" }] }),
      ),
    ).toContainEqual("images.0.color: That colour has no variants");
    expect(
      issues(product({ images: [{ mediaAssetId: "img1", type: "FRONT", color: null, alt: "" }] })),
    ).toContainEqual("images.0.alt: Every image needs alt text");
  });
});

describe("stock adjustment schema", () => {
  it("requires a quantity and a note for damage or corrections", () => {
    expect(
      stockAdjustmentSchema.safeParse({
        variantId: "v1",
        mode: "add",
        quantity: 0,
        reason: "RESTOCK",
      }).success,
    ).toBe(false);
    expect(
      stockAdjustmentSchema.safeParse({
        variantId: "v1",
        mode: "set",
        quantity: 0,
        reason: "CORRECTION",
        note: "Recount",
      }).success,
    ).toBe(true);
    expect(
      stockAdjustmentSchema.safeParse({
        variantId: "v1",
        mode: "remove",
        quantity: 2,
        reason: "DAMAGE",
      }).success,
    ).toBe(false);
    expect(
      stockAdjustmentSchema.safeParse({
        variantId: "v1",
        mode: "remove",
        quantity: 2.5,
        reason: "RESTOCK",
      }).success,
    ).toBe(false);
  });
});

describe("CSV", () => {
  it("parses quoted fields, escaped quotes, CRLF, a BOM, and blank lines", () => {
    expect(parseCsv('﻿sku,note\r\n"A-1","He said ""hi"", ok"\r\n\r\nB-2,"two\nlines"\n')).toEqual([
      ["sku", "note"],
      ["A-1", 'He said "hi", ok'],
      ["B-2", "two\nlines"],
    ]);
    expect(() => parseCsv('sku\n"unterminated')).toThrow(/Unclosed quote/);
  });

  it("writes CSV that round-trips and neutralises spreadsheet formulas", () => {
    const csv = toCsv([
      ["sku", "product", "stock"],
      ["A-1", 'Tee, "boxy"', 12],
      ["B-2", '=HYPERLINK("http://evil")', -3],
    ]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain(",-3\r\n");
    expect(parseCsv(csv)).toEqual([
      ["sku", "product", "stock"],
      ["A-1", 'Tee, "boxy"', "12"],
      ["B-2", '\'=HYPERLINK("http://evil")', "-3"],
    ]);
  });
});
