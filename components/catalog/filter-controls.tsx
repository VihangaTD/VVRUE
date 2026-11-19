"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";

import type { FacetGroup } from "@/components/catalog/catalog-context";
import type { CatalogFacets, FacetOption } from "@/lib/catalog/engine";
import { FIT_LABELS, toggleValue, type CatalogFilters, type Fit } from "@/lib/catalog/query";
import { getCurrencyExponent } from "@/lib/format/currency";
import { cn } from "@/lib/utils";

type FilterControlsProps = {
  filters: CatalogFilters;
  onChange: (filters: CatalogFilters) => void;
  facets: CatalogFacets;
  currency: string;
  hidden?: FacetGroup[];
};

function Group({
  title,
  children,
  defaultOpen = true,
  summary,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  summary?: string;
}) {
  return (
    <details open={defaultOpen} className="group/filter border-b border-border py-1">
      <summary className="flex h-12 cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <span className="eyebrow">
          {title}
          {summary ? <span className="ml-2 text-highlight">{summary}</span> : null}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 transition-transform group-open/filter:rotate-180"
        />
      </summary>
      <fieldset className="pb-4">
        <legend className="sr-only">{title}</legend>
        {children}
      </fieldset>
    </details>
  );
}

function CheckboxList({
  name,
  options,
  selected,
  onToggle,
  labelOf = (option) => option.label,
}: {
  name: string;
  options: FacetOption[];
  selected: readonly string[];
  onToggle: (value: string) => void;
  labelOf?: (option: FacetOption) => string;
}) {
  const id = useId();
  return (
    <ul className="space-y-0.5">
      {options.map((option) => {
        const checked = selected.includes(option.value);
        const disabled = option.count === 0 && !checked;
        const inputId = `${id}-${option.value}`;
        return (
          <li key={option.value}>
            <label
              htmlFor={inputId}
              className={cn(
                "flex min-h-10 cursor-pointer items-center gap-3 text-sm",
                disabled && "cursor-not-allowed text-muted-foreground/60",
              )}
            >
              <input
                id={inputId}
                type="checkbox"
                name={name}
                value={option.value}
                checked={checked}
                disabled={disabled}
                onChange={() => onToggle(option.value)}
                className="size-[1.125rem] shrink-0 accent-[var(--color-ink)]"
              />
              <span className="flex-1">{labelOf(option)}</span>
              <span className="font-mono text-xs text-muted-foreground">{option.count}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

function PriceRange({
  filters,
  onChange,
  bounds,
  currency,
}: {
  filters: CatalogFilters;
  onChange: (filters: CatalogFilters) => void;
  bounds: CatalogFacets["price"];
  currency: string;
}) {
  const id = useId();
  const unit = 10 ** getCurrencyExponent(currency);
  const symbol =
    new Intl.NumberFormat("en-US", { style: "currency", currency })
      .formatToParts(0)
      .find((part) => part.type === "currency")?.value ?? currency;
  const floor = bounds ? Math.floor(bounds.min / unit) : 0;
  const ceiling = bounds ? Math.ceil(bounds.max / unit) : 0;
  const [min, setMin] = useState(filters.priceMin?.toString() ?? "");
  const [max, setMax] = useState(filters.priceMax?.toString() ?? "");

  const commit = () => {
    const parse = (value: string) => {
      const number = Number.parseInt(value, 10);
      return Number.isSafeInteger(number) && number >= 0 ? number : null;
    };
    let priceMin = parse(min);
    let priceMax = parse(max);
    if (priceMin !== null && priceMax !== null && priceMin > priceMax)
      [priceMin, priceMax] = [priceMax, priceMin];
    if (priceMin !== filters.priceMin || priceMax !== filters.priceMax)
      onChange({ ...filters, priceMin, priceMax });
  };

  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      {(
        [
          ["min", "Min", min, setMin, floor],
          ["max", "Max", max, setMax, ceiling],
        ] as const
      ).map(([key, label, value, setValue, placeholder]) => (
        <label key={key} htmlFor={`${id}-${key}`} className="min-w-0 flex-1 space-y-1">
          <span className="eyebrow block text-muted-foreground">
            {label} ({symbol})
          </span>
          <input
            id={`${id}-${key}`}
            inputMode="numeric"
            pattern="[0-9]*"
            value={value}
            placeholder={String(placeholder)}
            onChange={(event) => setValue(event.target.value.replace(/\D/g, "").slice(0, 6))}
            onBlur={commit}
            className="h-11 w-full border border-input bg-transparent px-3 font-mono text-base md:h-10 md:text-sm"
          />
        </label>
      ))}
      <button
        type="submit"
        className="eyebrow h-11 border border-foreground px-3 transition-colors hover:bg-foreground hover:text-background md:h-10"
      >
        Go
      </button>
    </form>
  );
}

/** Every filter group for a catalog scope. Used by the desktop sidebar and the mobile sheet. */
export function FilterControls({
  filters,
  onChange,
  facets,
  currency,
  hidden = [],
}: FilterControlsProps) {
  const show = (group: FacetGroup) => !hidden.includes(group);
  const toggle = <K extends "categories" | "collections" | "sizes" | "colors" | "materials">(
    key: K,
    value: string,
  ) => onChange({ ...filters, [key]: toggleValue(filters[key], value) });

  return (
    <div className="border-t border-border">
      {show("categories") && facets.categories.length > 1 ? (
        <Group
          title="Category"
          summary={filters.categories.length ? String(filters.categories.length) : undefined}
        >
          <CheckboxList
            name="category"
            options={facets.categories}
            selected={filters.categories}
            onToggle={(value) => toggle("categories", value)}
          />
        </Group>
      ) : null}

      {show("sizes") && facets.sizes.length > 0 ? (
        <Group
          title="Size"
          summary={filters.sizes.length ? String(filters.sizes.length) : undefined}
        >
          <ul className="grid grid-cols-4 gap-2">
            {facets.sizes.map((option) => {
              const pressed = filters.sizes.includes(option.value);
              const disabled = option.count === 0 && !pressed;
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    aria-pressed={pressed}
                    disabled={disabled}
                    onClick={() => toggle("sizes", option.value)}
                    aria-label={`${option.value}, ${option.count} products`}
                    className={cn(
                      "eyebrow h-11 w-full border transition-colors",
                      pressed
                        ? "border-foreground bg-foreground text-background"
                        : "border-input hover:border-foreground",
                      disabled &&
                        "cursor-not-allowed border-border text-muted-foreground/50 line-through",
                    )}
                  >
                    {option.value}
                  </button>
                </li>
              );
            })}
          </ul>
        </Group>
      ) : null}

      {show("colors") && facets.colors.length > 0 ? (
        <Group
          title="Colour"
          summary={filters.colors.length ? String(filters.colors.length) : undefined}
        >
          <ul className="grid grid-cols-1 gap-1">
            {facets.colors.map((option) => {
              const pressed = filters.colors.includes(option.value);
              const disabled = option.count === 0 && !pressed;
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    aria-pressed={pressed}
                    disabled={disabled}
                    onClick={() => toggle("colors", option.value)}
                    className={cn(
                      "flex min-h-10 w-full items-center gap-3 px-1 text-left text-sm transition-colors hover:bg-muted",
                      pressed && "font-medium",
                      disabled && "cursor-not-allowed text-muted-foreground/50",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "size-5 shrink-0 rounded-full border border-foreground/20",
                        pressed && "ring-2 ring-foreground ring-offset-2 ring-offset-background",
                      )}
                      style={{ backgroundColor: option.hex ?? undefined }}
                    />
                    <span className="flex-1">{option.label}</span>
                    <span className="font-mono text-xs text-muted-foreground">{option.count}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Group>
      ) : null}

      {show("price") && facets.price ? (
        <Group
          title="Price"
          summary={filters.priceMin !== null || filters.priceMax !== null ? "•" : undefined}
        >
          <PriceRange
            key={`${filters.priceMin}-${filters.priceMax}`}
            filters={filters}
            onChange={onChange}
            bounds={facets.price}
            currency={currency}
          />
        </Group>
      ) : null}

      {show("inStock") ? (
        <Group title="Availability">
          <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={filters.inStock}
              onChange={() => onChange({ ...filters, inStock: !filters.inStock })}
              className="size-[1.125rem] accent-[var(--color-ink)]"
            />
            <span className="flex-1">In stock only</span>
            <span className="font-mono text-xs text-muted-foreground">{facets.inStockCount}</span>
          </label>
        </Group>
      ) : null}

      {show("collections") && facets.collections.length > 0 ? (
        <Group
          title="Collection"
          defaultOpen={false}
          summary={filters.collections.length ? String(filters.collections.length) : undefined}
        >
          <CheckboxList
            name="collection"
            options={facets.collections}
            selected={filters.collections}
            onToggle={(value) => toggle("collections", value)}
          />
        </Group>
      ) : null}

      {show("fits") && facets.fits.length > 1 ? (
        <Group
          title="Fit"
          defaultOpen={false}
          summary={filters.fits.length ? String(filters.fits.length) : undefined}
        >
          <CheckboxList
            name="fit"
            options={facets.fits}
            selected={filters.fits}
            onToggle={(value) =>
              onChange({ ...filters, fits: toggleValue(filters.fits, value as Fit) })
            }
            labelOf={(option) => FIT_LABELS[option.value as Fit] ?? option.label}
          />
        </Group>
      ) : null}

      {show("materials") && facets.materials.length > 1 ? (
        <Group
          title="Material"
          defaultOpen={false}
          summary={filters.materials.length ? String(filters.materials.length) : undefined}
        >
          <CheckboxList
            name="material"
            options={facets.materials}
            selected={filters.materials}
            onToggle={(value) => toggle("materials", value)}
          />
        </Group>
      ) : null}
    </div>
  );
}
