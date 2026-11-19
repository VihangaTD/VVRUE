import { describe, expect, it } from "vitest";

import {
  computeFacets,
  effectivePrice,
  filterRows,
  runCatalogQuery,
  sortRows,
  type CatalogRow,
  type CatalogVariant,
} from "@/lib/catalog/engine";
import {
  EMPTY_FILTERS,
  catalogHref,
  compareSizes,
  countActiveFilters,
  parseCatalogQuery,
  serializeCatalogQuery,
  slugifyValue,
  toggleValue,
  visibleIds,
  type CatalogFilters,
} from "@/lib/catalog/query";

const variant = (overrides: Partial<CatalogVariant> = {}): CatalogVariant => ({
  size: "M",
  color: "Washed Black",
  colorSlug: "washed-black",
  colorHex: "#2B2A28",
  available: 5,
  price: 5000,
  compareAtPrice: null,
  ...overrides,
});

const row = (overrides: Partial<CatalogRow> = {}): CatalogRow => ({
  id: "p",
  name: "Product",
  publishedAt: 1,
  isFeatured: false,
  isBestSeller: false,
  isNewArrival: false,
  unitsSold: 0,
  fit: "OVERSIZED",
  material: "100% cotton",
  materialSlug: "100-cotton",
  category: { slug: "t-shirts", name: "T-Shirts" },
  collections: [],
  variants: [variant()],
  isOnSale: false,
  rank: 0,
  ...overrides,
});

const filters = (overrides: Partial<CatalogFilters> = {}): CatalogFilters => ({
  ...EMPTY_FILTERS,
  ...overrides,
});

describe("catalog URL state", () => {
  it("parses, normalises, and rejects junk", () => {
    const query = parseCatalogQuery({
      size: ["m", "L", "M"],
      color: "Washed-Black,bone",
      fit: ["oversized", "spaceship"],
      category: "t-shirts",
      min: "80",
      max: "40",
      stock: "in",
      sort: "price-desc",
      page: "3",
      evil: "<script>",
      material: "bad value with spaces",
    });
    expect(query.filters).toEqual({
      ...EMPTY_FILTERS,
      categories: ["t-shirts"],
      sizes: ["L", "M"],
      colors: ["bone", "washed-black"],
      fits: ["OVERSIZED"],
      priceMin: 40,
      priceMax: 80,
      inStock: true,
    });
    expect(query.sort).toBe("price-desc");
    expect(query.page).toBe(3);
    expect(parseCatalogQuery({ sort: "drop", page: "-1" })).toMatchObject({
      sort: "featured",
      page: 1,
    });
    expect(parseCatalogQuery({ page: "9999" }).page).toBe(50);
  });

  it("serialises to a stable, minimal, shareable URL that round-trips", () => {
    const query = parseCatalogQuery({
      color: ["bone", "washed-black"],
      size: "M",
      sort: "newest",
      page: "2",
    });
    const href = catalogHref("/shop", query, { defaultSort: "newest" });
    expect(href).toBe("/shop?size=M&color=bone&color=washed-black&page=2");
    expect(
      parseCatalogQuery(new URLSearchParams(href.split("?")[1]), { defaultSort: "newest" }),
    ).toEqual(query);
    expect(serializeCatalogQuery(parseCatalogQuery({}), { q: "hood" }).toString()).toBe("q=hood");
  });

  it("counts and toggles filters", () => {
    expect(
      countActiveFilters(filters({ sizes: ["M"], priceMin: 10, priceMax: 20, inStock: true })),
    ).toBe(3);
    expect(toggleValue(["M"], "L")).toEqual(["L", "M"]);
    expect(toggleValue(["L", "M"], "M")).toEqual(["L"]);
  });

  it("orders sizes conventionally and slugifies values", () => {
    expect(["XL", "S", "XXL", "M", "28", "XS"].sort(compareSizes)).toEqual([
      "XS",
      "S",
      "M",
      "XL",
      "XXL",
      "28",
    ]);
    expect(slugifyValue("100% Organic Cotton Jersey")).toBe("100-organic-cotton-jersey");
  });
});

describe("catalog engine filters", () => {
  const tee = row({
    id: "tee",
    name: "Tee",
    variants: [
      variant({ size: "S", color: "Bone", colorSlug: "bone", available: 0, price: 4000 }),
      variant({ size: "M", color: "Bone", colorSlug: "bone", available: 3, price: 4000 }),
      variant({
        size: "M",
        color: "Washed Black",
        colorSlug: "washed-black",
        available: 0,
        price: 4500,
      }),
    ],
  });
  const hoodie = row({
    id: "hoodie",
    name: "Hoodie",
    fit: "BOXY",
    category: { slug: "hoodies", name: "Hoodies" },
    collections: [{ slug: "washed-series", name: "The Washed Series" }],
    variants: [variant({ size: "L", available: 2, price: 9800, compareAtPrice: 12000 })],
    isOnSale: true,
  });
  const rows = [tee, hoodie];

  it("requires one variant to satisfy size, colour, and stock together", () => {
    expect(
      filterRows(rows, filters({ sizes: ["M"], colors: ["washed-black"] })).map((r) => r.id),
    ).toEqual(["tee"]);
    // M exists in stock only in Bone, so M + Washed Black + in stock matches nothing.
    expect(
      filterRows(rows, filters({ sizes: ["M"], colors: ["washed-black"], inStock: true })),
    ).toHaveLength(0);
    expect(filterRows(rows, filters({ sizes: ["S"], inStock: true }))).toHaveLength(0);
  });

  it("filters by category, collection, fit, and material", () => {
    expect(filterRows(rows, filters({ categories: ["hoodies"] })).map((r) => r.id)).toEqual([
      "hoodie",
    ]);
    expect(filterRows(rows, filters({ collections: ["washed-series"] })).map((r) => r.id)).toEqual([
      "hoodie",
    ]);
    expect(filterRows(rows, filters({ fits: ["OVERSIZED"] })).map((r) => r.id)).toEqual(["tee"]);
    expect(filterRows(rows, filters({ materials: ["linen"] }))).toHaveLength(0);
  });

  it("filters by effective price of matching variants, in whole currency units", () => {
    expect(filterRows(rows, filters({ priceMax: 40 })).map((r) => r.id)).toEqual(["tee"]);
    expect(filterRows(rows, filters({ priceMin: 41 })).map((r) => r.id)).toEqual(["hoodie"]);
    // Washed Black variant is $45, so with that colour the tee no longer fits a $40 cap.
    expect(filterRows(rows, filters({ priceMax: 40, colors: ["washed-black"] }))).toHaveLength(0);
    expect(effectivePrice(tee, filters({ colors: ["washed-black"] }))).toBe(4500);
  });

  it("counts each facet against the other filters only", () => {
    const facets = computeFacets(rows, filters({ sizes: ["M"] }));
    // Selecting M still shows that L exists (in the hoodie).
    expect(facets.sizes.map((option) => [option.value, option.count])).toEqual([
      ["S", 1],
      ["M", 1],
      ["L", 1],
    ]);
    // Category counts respect the size selection.
    expect(facets.categories).toEqual([{ value: "t-shirts", label: "T-Shirts", count: 1 }]);
    expect(facets.inStockCount).toBe(1);
    expect(facets.price).toEqual({ min: 4000, max: 4000 });
  });

  it("keeps selected options visible even when they have no matches", () => {
    const facets = computeFacets(rows, filters({ colors: ["rust"] }));
    expect(facets.colors.find((option) => option.value === "rust")).toMatchObject({ count: 0 });
  });
});

describe("catalog engine sorting", () => {
  const a = row({
    id: "a",
    name: "Alpha",
    publishedAt: 3,
    unitsSold: 1,
    variants: [variant({ price: 6000 })],
  });
  const b = row({
    id: "b",
    name: "Bravo",
    publishedAt: 1,
    unitsSold: 9,
    isFeatured: true,
    variants: [variant({ price: 3000 })],
  });
  const c = row({
    id: "c",
    name: "Charlie",
    publishedAt: 2,
    unitsSold: 4,
    rank: 2,
    variants: [variant({ price: 4500 })],
  });
  const rows = [a, b, c];
  const ids = (sort: Parameters<typeof sortRows>[1]) =>
    sortRows(rows, sort, EMPTY_FILTERS).map((r) => r.id);

  it("supports every storefront sort", () => {
    expect(ids("featured")[0]).toBe("b");
    expect(ids("newest")).toEqual(["a", "c", "b"]);
    expect(ids("price-asc")).toEqual(["b", "c", "a"]);
    expect(ids("price-desc")).toEqual(["a", "c", "b"]);
    expect(ids("best-selling")).toEqual(["b", "c", "a"]);
    expect(ids("alphabetical")).toEqual(["a", "b", "c"]);
    expect(ids("relevance")[0]).toBe("c");
  });

  it("runs the full pipeline", () => {
    const result = runCatalogQuery(rows, {
      filters: filters({ priceMax: 50 }),
      sort: "price-desc",
    });
    expect(result.ids).toEqual(["c", "b"]);
    expect(result.facets.price).toEqual({ min: 3000, max: 6000 });
  });
});

describe("load more", () => {
  it("shows cumulative pages and reports whether more remain", () => {
    const ids = Array.from({ length: 50 }, (_, index) => index);
    expect(visibleIds(ids, 1)).toMatchObject({ hasMore: true });
    expect(visibleIds(ids, 1).visible).toHaveLength(24);
    expect(visibleIds(ids, 2).visible).toHaveLength(48);
    expect(visibleIds(ids, 3)).toMatchObject({ hasMore: false });
    expect(visibleIds(ids, 3).visible).toHaveLength(50);
  });
});
