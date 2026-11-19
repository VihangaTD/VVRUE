/**
 * Product-page variant logic. Pure functions shared by the client UI and
 * tests; the server re-validates every selection before anything is sold.
 */
import { compareSizes, slugifyValue } from "@/lib/catalog/query";

export type ClientVariant = {
  id: string;
  sku: string;
  size: string;
  color: string;
  colorSlug: string;
  colorHex: string | null;
  /** Effective unit price (minor units), including active campaigns. */
  price: number;
  compareAtPrice: number | null;
  /** Units purchasable, capped so exact stock levels above the cap aren't exposed. */
  available: number;
  isLowStock: boolean;
};

export type ColorOption = { name: string; slug: string; hex: string | null; inStock: boolean };
export type SizeOption = { size: string; variant: ClientVariant | null; inStock: boolean };

export function colorOptions(variants: readonly ClientVariant[]): ColorOption[] {
  const options = new Map<string, ColorOption>();
  for (const variant of variants) {
    const existing = options.get(variant.colorSlug);
    if (existing) existing.inStock ||= variant.available > 0;
    else
      options.set(variant.colorSlug, {
        name: variant.color,
        slug: variant.colorSlug,
        hex: variant.colorHex,
        inStock: variant.available > 0,
      });
  }
  return [...options.values()];
}

/** Every size the product comes in, resolved for one colour (null = not made in that colour). */
export function sizeOptions(variants: readonly ClientVariant[], colorSlug: string): SizeOption[] {
  const sizes = [...new Set(variants.map((variant) => variant.size))].sort(compareSizes);
  return sizes.map((size) => {
    const variant =
      variants.find((item) => item.colorSlug === colorSlug && item.size === size) ?? null;
    return { size, variant, inStock: (variant?.available ?? 0) > 0 };
  });
}

export function resolveVariant(
  variants: readonly ClientVariant[],
  colorSlug: string | null,
  size: string | null,
): ClientVariant | null {
  if (!colorSlug || !size) return null;
  return (
    variants.find((variant) => variant.colorSlug === colorSlug && variant.size === size) ?? null
  );
}

export type Selection = { colorSlug: string; size: string | null };

/**
 * Reads ?color=&size= from the URL. Unknown values are ignored: colour falls
 * back to the first colour with stock, size to "none selected".
 */
export function parseSelection(
  params: { get(name: string): string | null },
  variants: readonly ClientVariant[],
): Selection {
  const colors = colorOptions(variants);
  const requestedColor = slugifyValue(params.get("color") ?? "");
  const colorSlug =
    colors.find((color) => color.slug === requestedColor)?.slug ??
    colors.find((color) => color.inStock)?.slug ??
    colors[0]?.slug ??
    "";
  const requestedSize = (params.get("size") ?? "").toUpperCase();
  const size = variants.some(
    (variant) => variant.colorSlug === colorSlug && variant.size === requestedSize,
  )
    ? requestedSize
    : null;
  return { colorSlug, size };
}

/** Quantity limited to [1, min(available, perLineMax)]. */
export function clampQuantity(quantity: number, available: number, perLineMax: number): number {
  const ceiling = Math.max(1, Math.min(available, perLineMax));
  if (!Number.isFinite(quantity)) return 1;
  return Math.min(Math.max(1, Math.round(quantity)), ceiling);
}

export function cmToInches(cm: number): number {
  return Math.round((cm / 2.54) * 10) / 10;
}

export function inchesToCm(inches: number): number {
  return Math.round(inches * 2.54 * 10) / 10;
}

export function toClientVariant(
  variant: {
    id: string;
    sku: string;
    size: string;
    color: string;
    colorHex: string | null;
    price: number;
    compareAtPrice: number | null;
    available: number;
    isLowStock: boolean;
  },
  cap: number,
): ClientVariant {
  return {
    id: variant.id,
    sku: variant.sku,
    size: variant.size,
    color: variant.color,
    colorSlug: slugifyValue(variant.color),
    colorHex: variant.colorHex,
    price: variant.price,
    compareAtPrice: variant.compareAtPrice,
    available: Math.min(variant.available, cap),
    isLowStock: variant.isLowStock,
  };
}
