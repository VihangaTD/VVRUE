"use client";

import { X } from "lucide-react";

import { useCatalog } from "@/components/catalog/catalog-context";
import type { FacetOption } from "@/lib/catalog/engine";
import {
  countActiveFilters,
  EMPTY_FILTERS,
  FIT_LABELS,
  type CatalogFilters,
  type Fit,
} from "@/lib/catalog/query";
import { formatPrice } from "@/lib/format/currency";
import { getCurrencyExponent } from "@/lib/format/currency";

type Chip = { key: string; label: string; next: CatalogFilters };

const labelFor = (options: FacetOption[], value: string) =>
  options.find((option) => option.value === value)?.label ?? value;

/** Removable chips for every active filter, plus "Clear all". */
export function ActiveFilters() {
  const { query, facets, currency, apply } = useCatalog();
  const { filters } = query;
  if (countActiveFilters(filters) === 0) return null;

  const unit = 10 ** getCurrencyExponent(currency);
  const without = <K extends keyof CatalogFilters>(key: K, value: string) => ({
    ...filters,
    [key]: (filters[key] as string[]).filter((item) => item !== value),
  });

  const chips: Chip[] = [
    ...filters.categories.map((value) => ({
      key: `category-${value}`,
      label: labelFor(facets.categories, value),
      next: without("categories", value),
    })),
    ...filters.collections.map((value) => ({
      key: `collection-${value}`,
      label: labelFor(facets.collections, value),
      next: without("collections", value),
    })),
    ...filters.sizes.map((value) => ({
      key: `size-${value}`,
      label: `Size ${value}`,
      next: without("sizes", value),
    })),
    ...filters.colors.map((value) => ({
      key: `color-${value}`,
      label: labelFor(facets.colors, value),
      next: without("colors", value),
    })),
    ...filters.fits.map((value) => ({
      key: `fit-${value}`,
      label: FIT_LABELS[value as Fit],
      next: without("fits", value),
    })),
    ...filters.materials.map((value) => ({
      key: `material-${value}`,
      label: labelFor(facets.materials, value),
      next: without("materials", value),
    })),
    ...(filters.priceMin !== null || filters.priceMax !== null
      ? [
          {
            key: "price",
            label: `${filters.priceMin !== null ? formatPrice(filters.priceMin * unit, currency, { compactWholeAmounts: true }) : "Any"} – ${
              filters.priceMax !== null
                ? formatPrice(filters.priceMax * unit, currency, { compactWholeAmounts: true })
                : "Any"
            }`,
            next: { ...filters, priceMin: null, priceMax: null },
          },
        ]
      : []),
    ...(filters.inStock
      ? [{ key: "stock", label: "In stock", next: { ...filters, inStock: false } }]
      : []),
  ];

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters" role="group">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={() => apply({ ...query, filters: chip.next, page: 1 })}
          className="eyebrow inline-flex h-9 items-center gap-2 border border-foreground/30 px-3 transition-colors hover:border-foreground hover:bg-foreground hover:text-background"
          aria-label={`Remove filter: ${chip.label}`}
        >
          {chip.label}
          <X aria-hidden="true" className="size-3" />
        </button>
      ))}
      <button
        type="button"
        onClick={() => apply({ ...query, filters: EMPTY_FILTERS, page: 1 })}
        className="eyebrow h-9 px-2 text-muted-foreground underline underline-offset-4 hover:text-foreground"
      >
        Clear all
      </button>
    </div>
  );
}
