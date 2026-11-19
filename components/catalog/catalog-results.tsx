import { SearchX, Shirt } from "lucide-react";
import Link from "next/link";

import { CatalogProvider, type FacetGroup } from "@/components/catalog/catalog-context";
import { CatalogLayout } from "@/components/catalog/catalog-layout";
import { EmptyState } from "@/components/shared/empty-state";
import { ProductGrid } from "@/components/store/product-grid";
import { Button } from "@/components/ui/button";
import {
  catalogHref,
  countActiveFilters,
  EMPTY_FILTERS,
  parseCatalogQuery,
  type CatalogScope,
} from "@/lib/catalog/query";
import type { ProductSort } from "@/lib/catalog/sorts";
import { queryCatalog } from "@/lib/storefront/catalog-search";

export type CatalogResultsProps = {
  scope: CatalogScope;
  searchParams: Record<string, string | string[] | undefined>;
  basePath: string;
  label: string;
  defaultSort?: ProductSort;
  sortOptions?: ProductSort[];
  hiddenGroups?: FacetGroup[];
  q?: string;
  emptyTitle?: string;
  emptyDescription?: string;
};

export const DEFAULT_SORTS: ProductSort[] = [
  "featured",
  "newest",
  "price-asc",
  "price-desc",
  "best-selling",
  "alphabetical",
];

/** Runs the catalog query for the URL and renders filters, grid, and load-more. */
export async function CatalogResults({
  scope,
  searchParams,
  basePath,
  label,
  defaultSort = "featured",
  sortOptions = DEFAULT_SORTS,
  hiddenGroups = [],
  q,
  emptyTitle = "Nothing here yet",
  emptyDescription = "New pieces are on the way. Check back soon.",
}: CatalogResultsProps) {
  const query = parseCatalogQuery(searchParams, { defaultSort });
  const result = await queryCatalog(scope, query);
  const filtered = countActiveFilters(query.filters) > 0;
  const hrefOptions = { defaultSort, q };

  return (
    <CatalogProvider
      scope={scope}
      basePath={basePath}
      defaultSort={defaultSort}
      sortOptions={sortOptions}
      q={q}
      query={query}
      facets={result.facets}
      total={result.total}
      currency={result.currency}
      hiddenGroups={hiddenGroups}
    >
      <CatalogLayout>
        {result.items.length === 0 ? (
          filtered ? (
            <EmptyState
              tone="editorial"
              title="No matches"
              description="Nothing fits every filter you picked. Remove one or two to see more."
              icon={SearchX}
              action={
                <Button asChild variant="outline">
                  <Link
                    href={catalogHref(
                      basePath,
                      { ...query, filters: EMPTY_FILTERS, page: 1 },
                      hrefOptions,
                    )}
                    scroll={false}
                  >
                    Clear filters
                  </Link>
                </Button>
              }
            />
          ) : (
            <EmptyState
              tone="editorial"
              title={emptyTitle}
              description={emptyDescription}
              icon={Shirt}
              action={
                <Button asChild variant="outline">
                  <Link href="/shop">Shop all</Link>
                </Button>
              }
            />
          )
        ) : (
          <div className="space-y-12">
            <ProductGrid
              products={result.items}
              label={label}
              priorityCount={4}
              preferredColors={query.filters.colors}
            />
            <nav
              aria-label="More products"
              className="flex flex-col items-center gap-4 border-t border-border pt-8"
            >
              <p className="eyebrow text-muted-foreground" aria-live="polite">
                Showing {result.shown} of {result.total}
              </p>
              <div className="h-0.5 w-48 bg-muted" aria-hidden="true">
                <div
                  className="h-full bg-foreground"
                  style={{ width: `${(result.shown / result.total) * 100}%` }}
                />
              </div>
              {result.hasMore ? (
                <Button asChild variant="outline" size="lg">
                  <Link
                    href={catalogHref(basePath, { ...query, page: query.page + 1 }, hrefOptions)}
                    scroll={false}
                    rel="next"
                  >
                    Load more
                  </Link>
                </Button>
              ) : null}
            </nav>
          </div>
        )}
      </CatalogLayout>
    </CatalogProvider>
  );
}
