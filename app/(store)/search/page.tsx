import { Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { BRAND } from "@/lib/brand";
import { CatalogResults, DEFAULT_SORTS } from "@/components/catalog/catalog-results";
import { CatalogSkeleton } from "@/components/catalog/product-grid-skeleton";
import { Container } from "@/components/shared/container";
import { ProductGrid } from "@/components/store/product-grid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getProductCards } from "@/lib/storefront/catalog";
import { getSearchSuggestions } from "@/lib/storefront/catalog-search";
import { searchQuerySchema } from "@/lib/validations/common";

export const metadata: Metadata = {
  title: "Search",
  description: `Search ${BRAND.name} tees and hoodies by name, style, colour, or finish.`,
  robots: { index: false, follow: true },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function readQuery(params: Record<string, string | string[] | undefined>) {
  const raw = Array.isArray(params.q) ? params.q[0] : params.q;
  const parsed = searchQuerySchema.safeParse(raw ?? "");
  return parsed.success ? parsed.data : "";
}

async function SearchForm({ searchParams }: { searchParams: SearchParams }) {
  const query = readQuery(await searchParams);
  return (
    <form role="search" method="get" action="/search" className="flex max-w-2xl gap-2">
      <label htmlFor="search-page-q" className="sr-only">
        Search products
      </label>
      <Input
        id="search-page-q"
        name="q"
        type="search"
        defaultValue={query}
        placeholder="Hoodie, washed, boxy…"
        autoComplete="off"
        enterKeyHint="search"
        className="h-12"
      />
      <Button type="submit" size="lg">
        <Search data-icon="inline-start" aria-hidden="true" />
        Search
      </Button>
    </form>
  );
}

async function NoQuery() {
  const popular = await getSearchSuggestions("");
  const products = await getProductCards(popular.products.map((product) => product.id));
  return (
    <div className="space-y-12">
      {popular.terms.length > 0 ? (
        <div className="space-y-4">
          <h2 className="eyebrow text-muted-foreground">Popular searches</h2>
          <ul className="flex flex-wrap gap-2">
            {popular.terms.map((term) => (
              <li key={term}>
                <Link
                  href={`/search?q=${encodeURIComponent(term)}`}
                  className="eyebrow inline-flex h-10 items-center border border-foreground/30 px-4 transition-colors hover:border-foreground hover:bg-foreground hover:text-background"
                >
                  {term}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {products.length > 0 ? (
        <div className="space-y-6">
          <h2 className="display text-4xl">Best sellers</h2>
          <ProductGrid products={products} label="Best sellers" />
        </div>
      ) : null}
    </div>
  );
}

async function Results({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const query = readQuery(params);
  if (!query) return <NoQuery />;

  return (
    <div className="space-y-6">
      <h2 className="text-sm">
        Results for <span className="font-medium">“{query}”</span>
      </h2>
      <CatalogResults
        scope={{ kind: "search", q: query }}
        searchParams={params}
        basePath="/search"
        q={query}
        label={`Search results for ${query}`}
        defaultSort="relevance"
        sortOptions={["relevance", ...DEFAULT_SORTS]}
        emptyTitle="No matches"
        emptyDescription={`Nothing matched “${query}”. Try a broader word like “tee”, “hoodie”, or a colour.`}
      />
    </div>
  );
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <>
      <header className="border-b border-border">
        <Container className="space-y-8 py-12 sm:py-16">
          <h1 className="display text-[clamp(3.5rem,12vw,9rem)] tracking-tightest">Search</h1>
          <Suspense fallback={<div className="h-12 max-w-2xl" />}>
            <SearchForm searchParams={searchParams} />
          </Suspense>
        </Container>
      </header>
      <Container className="py-8 sm:py-12">
        <Suspense fallback={<CatalogSkeleton />}>
          <Results searchParams={searchParams} />
        </Suspense>
      </Container>
    </>
  );
}
