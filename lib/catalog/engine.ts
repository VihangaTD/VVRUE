/**
 * Pure catalog filtering, faceting, and sorting over lightweight product
 * rows loaded from PostgreSQL (see lib/storefront/catalog-search.ts).
 *
 * Doing this step in TypeScript keeps a single definition of every filter,
 * lets price filters and price sorting use the *effective* selling price
 * (variant overrides + active campaigns, exactly what checkout charges), and
 * gives accurate facet counts where each facet ignores its own selection.
 */
import type { ProductSort } from "@/lib/catalog/sorts";
import { compareSizes, type CatalogFilters, type Fit } from "@/lib/catalog/query";

export type CatalogVariant = {
  size: string;
  color: string;
  colorSlug: string;
  colorHex: string | null;
  available: number;
  /** Effective unit price in minor units. */
  price: number;
  compareAtPrice: number | null;
};

export type CatalogRow = {
  id: string;
  name: string;
  /** Epoch ms; 0 when unpublished (never in storefront scopes). */
  publishedAt: number;
  isFeatured: boolean;
  isBestSeller: boolean;
  isNewArrival: boolean;
  unitsSold: number;
  fit: Fit;
  material: string | null;
  materialSlug: string | null;
  category: { slug: string; name: string };
  collections: Array<{ slug: string; name: string }>;
  variants: CatalogVariant[];
  isOnSale: boolean;
  /** Text-search relevance (0 when not searching). */
  rank: number;
};

export type FacetOption = { value: string; label: string; count: number; hex?: string | null };

export type CatalogFacets = {
  categories: FacetOption[];
  collections: FacetOption[];
  sizes: FacetOption[];
  colors: FacetOption[];
  fits: FacetOption[];
  materials: FacetOption[];
  inStockCount: number;
  /** Bounds of effective prices in minor units across the other filters. */
  price: { min: number; max: number } | null;
};

type FacetKey =
  "categories" | "collections" | "sizes" | "colors" | "fits" | "materials" | "price" | "inStock";

/** Variants that satisfy the variant-level filters, optionally ignoring one facet. */
function matchingVariants(row: CatalogRow, filters: CatalogFilters, ignore?: FacetKey) {
  return row.variants.filter(
    (variant) =>
      (ignore === "sizes" || filters.sizes.length === 0 || filters.sizes.includes(variant.size)) &&
      (ignore === "colors" ||
        filters.colors.length === 0 ||
        filters.colors.includes(variant.colorSlug)) &&
      (ignore === "inStock" || !filters.inStock || variant.available > 0),
  );
}

/** Lowest effective price among the variants that match the current filters. */
export function effectivePrice(row: CatalogRow, filters: CatalogFilters): number | null {
  const variants = matchingVariants(row, filters);
  return variants.length ? Math.min(...variants.map((variant) => variant.price)) : null;
}

function matches(
  row: CatalogRow,
  filters: CatalogFilters,
  minorUnit: number,
  ignore?: FacetKey,
): boolean {
  if (
    ignore !== "categories" &&
    filters.categories.length &&
    !filters.categories.includes(row.category.slug)
  )
    return false;
  if (
    ignore !== "collections" &&
    filters.collections.length &&
    !row.collections.some((collection) => filters.collections.includes(collection.slug))
  ) {
    return false;
  }
  if (ignore !== "fits" && filters.fits.length && !filters.fits.includes(row.fit)) return false;
  if (
    ignore !== "materials" &&
    filters.materials.length &&
    !(row.materialSlug && filters.materials.includes(row.materialSlug))
  ) {
    return false;
  }

  const variants = matchingVariants(row, filters, ignore);
  if (variants.length === 0) return false;

  if (ignore !== "price" && (filters.priceMin !== null || filters.priceMax !== null)) {
    const lowest = Math.min(...variants.map((variant) => variant.price));
    if (filters.priceMin !== null && lowest < filters.priceMin * minorUnit) return false;
    if (filters.priceMax !== null && lowest > filters.priceMax * minorUnit) return false;
  }
  return true;
}

export function filterRows(rows: readonly CatalogRow[], filters: CatalogFilters, minorUnit = 100) {
  return rows.filter((row) => matches(row, filters, minorUnit));
}

function countBy(
  rows: readonly CatalogRow[],
  keysOf: (row: CatalogRow) => Array<{ value: string; label: string; hex?: string | null }>,
) {
  const counts = new Map<string, FacetOption>();
  for (const row of rows) {
    const seen = new Set<string>();
    for (const key of keysOf(row)) {
      if (seen.has(key.value)) continue;
      seen.add(key.value);
      const existing = counts.get(key.value);
      if (existing) existing.count += 1;
      else counts.set(key.value, { ...key, count: 1 });
    }
  }
  return [...counts.values()];
}

/**
 * Facet options with counts. Each facet is counted against rows matching all
 * *other* filters, so selecting "M" still shows how many products come in "L".
 * Options that are currently selected are always kept, even at zero.
 */
export function computeFacets(
  rows: readonly CatalogRow[],
  filters: CatalogFilters,
  minorUnit = 100,
): CatalogFacets {
  const without = (facet: FacetKey) =>
    rows.filter((row) => matches(row, filters, minorUnit, facet));
  const keepSelected = (
    options: FacetOption[],
    selected: readonly string[],
    labelOf = (value: string) => value,
  ) => {
    for (const value of selected) {
      if (!options.some((option) => option.value === value))
        options.push({ value, label: labelOf(value), count: 0 });
    }
    return options;
  };

  const byLabel = (a: FacetOption, b: FacetOption) => a.label.localeCompare(b.label);

  const categories = keepSelected(
    countBy(without("categories"), (row) => [
      { value: row.category.slug, label: row.category.name },
    ]),
    filters.categories,
  ).sort(byLabel);

  const collections = keepSelected(
    countBy(without("collections"), (row) =>
      row.collections.map((c) => ({ value: c.slug, label: c.name })),
    ),
    filters.collections,
  ).sort(byLabel);

  const sizes = keepSelected(
    countBy(without("sizes"), (row) =>
      matchingVariants(row, filters, "sizes").map((variant) => ({
        value: variant.size,
        label: variant.size,
      })),
    ),
    filters.sizes,
  ).sort((a, b) => compareSizes(a.value, b.value));

  const colors = keepSelected(
    countBy(without("colors"), (row) =>
      matchingVariants(row, filters, "colors").map((variant) => ({
        value: variant.colorSlug,
        label: variant.color,
        hex: variant.colorHex,
      })),
    ),
    filters.colors,
  ).sort(byLabel);

  const fits = keepSelected(
    countBy(without("fits"), (row) => [{ value: row.fit, label: row.fit }]),
    filters.fits,
  ).sort(byLabel);

  const materials = keepSelected(
    countBy(without("materials"), (row) =>
      row.material && row.materialSlug ? [{ value: row.materialSlug, label: row.material }] : [],
    ),
    filters.materials,
  ).sort(byLabel);

  const inStockCount = without("inStock").filter((row) =>
    matchingVariants(row, filters, "inStock").some((variant) => variant.available > 0),
  ).length;

  const prices = without("price").flatMap((row) => {
    const variants = matchingVariants(row, filters);
    return variants.length ? [Math.min(...variants.map((variant) => variant.price))] : [];
  });

  return {
    categories,
    collections,
    sizes,
    colors,
    fits,
    materials,
    inStockCount,
    price: prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null,
  };
}

const byFeatured = (a: CatalogRow, b: CatalogRow) =>
  Number(b.isFeatured) - Number(a.isFeatured) ||
  Number(b.isBestSeller) - Number(a.isBestSeller) ||
  b.publishedAt - a.publishedAt ||
  a.name.localeCompare(b.name);

export function sortRows(
  rows: readonly CatalogRow[],
  sort: ProductSort,
  filters: CatalogFilters,
): CatalogRow[] {
  const priceOf = (row: CatalogRow) => effectivePrice(row, filters) ?? Number.MAX_SAFE_INTEGER;
  const sorted = [...rows];
  switch (sort) {
    case "featured":
      return sorted.sort(byFeatured);
    case "newest":
      return sorted.sort((a, b) => b.publishedAt - a.publishedAt || a.name.localeCompare(b.name));
    case "price-asc":
      return sorted.sort((a, b) => priceOf(a) - priceOf(b) || a.name.localeCompare(b.name));
    case "price-desc":
      return sorted.sort((a, b) => priceOf(b) - priceOf(a) || a.name.localeCompare(b.name));
    case "best-selling":
      return sorted.sort(
        (a, b) =>
          b.unitsSold - a.unitsSold ||
          Number(b.isBestSeller) - Number(a.isBestSeller) ||
          byFeatured(a, b),
      );
    case "alphabetical":
      return sorted.sort((a, b) => a.name.localeCompare(b.name));
    case "relevance":
      return sorted.sort((a, b) => b.rank - a.rank || byFeatured(a, b));
  }
}

/** Full pipeline: filter → facets → sort. Returns ordered ids so callers can paginate. */
export function runCatalogQuery(
  rows: readonly CatalogRow[],
  { filters, sort }: { filters: CatalogFilters; sort: ProductSort },
  minorUnit = 100,
) {
  const filtered = filterRows(rows, filters, minorUnit);
  return {
    ids: sortRows(filtered, sort, filters).map((row) => row.id),
    facets: computeFacets(rows, filters, minorUnit),
  };
}
