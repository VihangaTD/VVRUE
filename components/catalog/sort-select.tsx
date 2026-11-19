"use client";

import { useCatalog } from "@/components/catalog/catalog-context";
import { serializeCatalogQuery } from "@/lib/catalog/query";
import { isProductSort, SORT_LABELS } from "@/lib/catalog/sorts";

/**
 * Sort control. With JavaScript it updates the URL in a transition; without,
 * it's a GET form that preserves the current filters.
 */
export function SortSelect() {
  const { query, sortOptions, defaultSort, apply, q } = useCatalog();
  const preserved = serializeCatalogQuery({ ...query, page: 1 }, { defaultSort, q });
  preserved.delete("sort");

  return (
    <form method="get" className="flex items-center gap-2">
      {[...preserved.entries()].map(([key, value], index) => (
        <input key={`${key}-${value}-${index}`} type="hidden" name={key} value={value} />
      ))}
      <label htmlFor="catalog-sort" className="eyebrow text-muted-foreground">
        Sort
      </label>
      <select
        id="catalog-sort"
        name="sort"
        value={query.sort}
        onChange={(event) => {
          const sort = event.target.value;
          if (isProductSort(sort)) apply({ ...query, sort, page: 1 });
        }}
        className="h-10 max-w-[11rem] border border-input bg-transparent px-2 font-mono text-xs tracking-wider uppercase focus-visible:outline-2 focus-visible:outline-ring sm:max-w-none"
      >
        {sortOptions.map((option) => (
          <option key={option} value={option}>
            {SORT_LABELS[option]}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="eyebrow h-10 border border-foreground px-3">
          Apply
        </button>
      </noscript>
    </form>
  );
}
