/**
 * Catalog URL state: parsing and serialising shareable filter URLs.
 * Pure module (client + server). Every value from the URL is untrusted and
 * normalised here: unknown keys are dropped, lists are de-duplicated and
 * sorted, and output order is stable so equal filters produce equal URLs.
 */
import { FitType } from "@/lib/generated/prisma/enums";
import { isProductSort, type ProductSort } from "@/lib/catalog/sorts";

export const CATALOG_PAGE_SIZE = 24;
const MAX_VALUES = 20;
const MAX_PAGE = 50;
const VALUE_PATTERN = /^[A-Za-z0-9-]{1,60}$/;

export const FIT_TYPES = Object.values(FitType);
export type Fit = (typeof FIT_TYPES)[number];

export type CatalogFilters = {
  categories: string[];
  collections: string[];
  sizes: string[];
  /** Colour slugs, e.g. "washed-black". */
  colors: string[];
  fits: Fit[];
  /** Material slugs. */
  materials: string[];
  /** Whole currency units (e.g. dollars). */
  priceMin: number | null;
  priceMax: number | null;
  inStock: boolean;
};

export type CatalogQuery = {
  filters: CatalogFilters;
  sort: ProductSort;
  /** "Load more" page: results 1..page*CATALOG_PAGE_SIZE are shown. */
  page: number;
};

export type CatalogScope =
  | { kind: "all" }
  | { kind: "category"; slug: string }
  | { kind: "collection"; slug: string }
  | { kind: "new" }
  | { kind: "best" }
  | { kind: "sale" }
  | { kind: "search"; q: string };

export const EMPTY_FILTERS: CatalogFilters = {
  categories: [],
  collections: [],
  sizes: [],
  colors: [],
  fits: [],
  materials: [],
  priceMin: null,
  priceMax: null,
  inStock: false,
};

type RawParams = Record<string, string | string[] | undefined> | URLSearchParams;

function readAll(params: RawParams, key: string): string[] {
  if (params instanceof URLSearchParams) return params.getAll(key);
  const value = params[key];
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

function readOne(params: RawParams, key: string): string | undefined {
  return readAll(params, key)[0];
}

/** Normalise first, then de-duplicate and sort, so "m" and "M" collapse to one value. */
function list(
  params: RawParams,
  key: string,
  normalize: (value: string) => string = (value) => value,
): string[] {
  const values = readAll(params, key)
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter((value) => VALUE_PATTERN.test(value))
    .map(normalize);
  return [...new Set(values)].sort().slice(0, MAX_VALUES);
}

function price(params: RawParams, key: string): number | null {
  const raw = readOne(params, key);
  if (!raw) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isSafeInteger(value) && value >= 0 && value <= 100_000 ? value : null;
}

export function slugifyValue(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function parseCatalogQuery(
  params: RawParams,
  { defaultSort = "featured" }: { defaultSort?: ProductSort } = {},
): CatalogQuery {
  let priceMin = price(params, "min");
  let priceMax = price(params, "max");
  if (priceMin !== null && priceMax !== null && priceMin > priceMax) {
    [priceMin, priceMax] = [priceMax, priceMin];
  }
  const sort = readOne(params, "sort");
  const page = Number.parseInt(readOne(params, "page") ?? "1", 10);

  return {
    filters: {
      categories: list(params, "category", (value) => value.toLowerCase()),
      collections: list(params, "collection", (value) => value.toLowerCase()),
      sizes: list(params, "size", (size) => size.toUpperCase()),
      colors: list(params, "color", (color) => color.toLowerCase()),
      fits: list(params, "fit", (fit) => fit.toUpperCase()).filter((fit): fit is Fit =>
        (FIT_TYPES as readonly string[]).includes(fit),
      ),
      materials: list(params, "material", (material) => material.toLowerCase()),
      priceMin,
      priceMax,
      inStock: readOne(params, "stock") === "in",
    },
    sort: isProductSort(sort) ? sort : defaultSort,
    page: Number.isSafeInteger(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1,
  };
}

/** Stable, minimal query string (defaults omitted). `q` is preserved for search. */
export function serializeCatalogQuery(
  query: CatalogQuery,
  { defaultSort = "featured", q }: { defaultSort?: ProductSort; q?: string } = {},
): URLSearchParams {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  const { filters } = query;
  for (const value of filters.categories) params.append("category", value);
  for (const value of filters.collections) params.append("collection", value);
  for (const value of filters.sizes) params.append("size", value);
  for (const value of filters.colors) params.append("color", value);
  for (const value of filters.fits) params.append("fit", value.toLowerCase());
  for (const value of filters.materials) params.append("material", value);
  if (filters.priceMin !== null) params.set("min", String(filters.priceMin));
  if (filters.priceMax !== null) params.set("max", String(filters.priceMax));
  if (filters.inStock) params.set("stock", "in");
  if (query.sort !== defaultSort) params.set("sort", query.sort);
  if (query.page > 1) params.set("page", String(query.page));
  return params;
}

export function catalogHref(
  basePath: string,
  query: CatalogQuery,
  options?: Parameters<typeof serializeCatalogQuery>[1],
) {
  const search = serializeCatalogQuery(query, options).toString();
  return search ? `${basePath}?${search}` : basePath;
}

export function countActiveFilters(filters: CatalogFilters): number {
  return (
    filters.categories.length +
    filters.collections.length +
    filters.sizes.length +
    filters.colors.length +
    filters.fits.length +
    filters.materials.length +
    (filters.priceMin !== null || filters.priceMax !== null ? 1 : 0) +
    (filters.inStock ? 1 : 0)
  );
}

export function toggleValue<T extends string>(values: readonly T[], value: T): T[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value].sort();
}

/** Canonical key for caching a scope. */
export function scopeKey(scope: CatalogScope): string {
  switch (scope.kind) {
    case "category":
    case "collection":
      return `${scope.kind}:${scope.slug}`;
    case "search":
      return `search:${scope.q.toLowerCase()}`;
    default:
      return scope.kind;
  }
}

export const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];

export function compareSizes(a: string, b: string): number {
  const ai = SIZE_ORDER.indexOf(a);
  const bi = SIZE_ORDER.indexOf(b);
  if (ai !== -1 && bi !== -1) return ai - bi;
  if (ai !== -1) return -1;
  if (bi !== -1) return 1;
  return a.localeCompare(b, undefined, { numeric: true });
}

export const FIT_LABELS: Record<Fit, string> = {
  OVERSIZED: "Oversized",
  BOXY: "Boxy",
  RELAXED: "Relaxed",
  REGULAR: "Regular",
  SLIM: "Slim",
  CROPPED: "Cropped",
};

/** Ids visible for a cumulative "load more" page. */
export function visibleIds<T>(ids: readonly T[], page: number, pageSize = CATALOG_PAGE_SIZE) {
  const visible = ids.slice(0, Math.max(1, page) * pageSize);
  return { visible, hasMore: visible.length < ids.length };
}
