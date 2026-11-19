import { CatalogSkeleton } from "@/components/catalog/product-grid-skeleton";
import { Container } from "@/components/shared/container";
import { Skeleton } from "@/components/ui/skeleton";

/** Route-level loading UI. Shapes mirror the real pages to avoid layout shift. */

export function CatalogPageSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading products…</span>
      <header className="border-b border-border">
        <Container className="space-y-4 py-12 sm:py-16">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-20 w-2/3 max-w-xl sm:h-28" />
        </Container>
      </header>
      <Container className="py-8 sm:py-12">
        <CatalogSkeleton />
      </Container>
    </div>
  );
}

export function ProductPageSkeleton() {
  return (
    <Container className="py-6 sm:py-10" aria-busy="true">
      <span className="sr-only">Loading product…</span>
      <Skeleton className="mb-6 h-3 w-48" />
      {/* Mirrors the product layout: the gallery stack (wide first shot, then
          a pair on desktop) beside the buy column, so nothing jumps on load. */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-14">
        <div className="-mx-4 grid grid-cols-1 gap-2 sm:-mx-6 lg:mx-0 lg:grid-cols-2">
          <Skeleton className="aspect-[4/5] w-full lg:col-span-2" />
          <Skeleton className="hidden aspect-[4/5] w-full lg:block" />
          <Skeleton className="hidden aspect-[4/5] w-full lg:block" />
        </div>
        <div className="space-y-5">
          <Skeleton className="h-16 w-3/4" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-16 w-full" />
          <div className="flex gap-2">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-11 w-12" />
            ))}
          </div>
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </Container>
  );
}

export function ContentPageSkeleton() {
  return (
    <Container size="narrow" className="space-y-6 py-12 sm:py-16" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <Skeleton className="h-16 w-2/3" />
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} className="h-4 w-full" />
      ))}
    </Container>
  );
}
