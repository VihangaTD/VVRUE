"use client";

import { ActiveFilters } from "@/components/catalog/active-filters";
import { useCatalog } from "@/components/catalog/catalog-context";
import { FilterControls } from "@/components/catalog/filter-controls";
import { FilterSheet } from "@/components/catalog/filter-sheet";
import { SortSelect } from "@/components/catalog/sort-select";
import { countActiveFilters, EMPTY_FILTERS } from "@/lib/catalog/query";
import { pluralize } from "@/lib/format/text";
import { cn } from "@/lib/utils";

/**
 * Catalog chrome: instant-apply sidebar on xl screens, filter sheet below
 * that, sort, active-filter chips, and a dimmed state while the next result
 * set renders. The product grid itself arrives server-rendered as children.
 */
export function CatalogLayout({ children }: { children: React.ReactNode }) {
  const { query, facets, currency, hiddenGroups, total, isPending, apply } = useCatalog();
  const active = countActiveFilters(query.filters);

  return (
    <div className="xl:grid xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-10">
      <aside className="hidden xl:block" aria-labelledby="catalog-filters-title">
        <div className="sticky top-32 max-h-[calc(100dvh-9rem)] overflow-y-auto overscroll-contain pr-2 pb-8">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="catalog-filters-title" className="eyebrow">
              Filter
            </h2>
            {active > 0 ? (
              <button
                type="button"
                onClick={() => apply({ ...query, filters: EMPTY_FILTERS, page: 1 })}
                className="eyebrow text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                Clear all
              </button>
            ) : null}
          </div>
          <FilterControls
            filters={query.filters}
            onChange={(filters) => apply({ ...query, filters, page: 1 })}
            facets={facets}
            currency={currency}
            hidden={hiddenGroups}
          />
        </div>
      </aside>

      <div className="min-w-0 space-y-6">
        {/* Phones: Filter and Sort share one row, the count sits beneath. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <FilterSheet />
          <p
            className="eyebrow order-last w-full text-muted-foreground sm:order-none sm:mr-auto sm:w-auto"
            aria-live="polite"
            aria-atomic="true"
          >
            {pluralize(total, "product")}
          </p>
          <SortSelect />
        </div>
        <ActiveFilters />
        <div
          aria-busy={isPending || undefined}
          className={cn(
            "transition-opacity duration-200",
            isPending && "pointer-events-none opacity-50",
          )}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
