"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useTransition } from "react";

import type { CatalogFacets } from "@/lib/catalog/engine";
import { catalogHref, type CatalogQuery, type CatalogScope } from "@/lib/catalog/query";
import type { ProductSort } from "@/lib/catalog/sorts";

export type FacetGroup =
  "categories" | "collections" | "sizes" | "colors" | "price" | "inStock" | "fits" | "materials";

type CatalogContextValue = {
  scope: CatalogScope;
  basePath: string;
  defaultSort: ProductSort;
  sortOptions: ProductSort[];
  q?: string;
  query: CatalogQuery;
  facets: CatalogFacets;
  total: number;
  currency: string;
  hiddenGroups: FacetGroup[];
  isPending: boolean;
  /** Navigates to the given query (page resets to 1 unless set). */
  apply: (next: CatalogQuery) => void;
  hrefFor: (next: CatalogQuery) => string;
};

const CatalogContext = createContext<CatalogContextValue | null>(null);

export function useCatalog() {
  const value = use(CatalogContext);
  if (!value) throw new Error("useCatalog must be used inside <CatalogProvider>");
  return value;
}

/**
 * Owns URL-driven catalog state. Filter/sort changes push a new shareable URL
 * inside a transition, so the current grid stays on screen (dimmed) while the
 * server renders the next result set.
 */
export function CatalogProvider({
  children,
  ...value
}: Omit<CatalogContextValue, "isPending" | "apply" | "hrefFor"> & { children: React.ReactNode }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const hrefFor = useCallback(
    (next: CatalogQuery) =>
      catalogHref(value.basePath, next, { defaultSort: value.defaultSort, q: value.q }),
    [value.basePath, value.defaultSort, value.q],
  );
  const apply = useCallback(
    (next: CatalogQuery) => {
      startTransition(() => {
        router.push(hrefFor(next), { scroll: false });
      });
    },
    [hrefFor, router],
  );

  return (
    <CatalogContext value={{ ...value, isPending, apply, hrefFor }}>{children}</CatalogContext>
  );
}
