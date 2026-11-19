import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the catalog grid so content doesn't jump when results stream in. */
export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-8">
      <span className="sr-only">Loading products…</span>
      <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-5">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="space-y-3">
            <Skeleton className="aspect-[4/5] w-full" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Toolbar + sidebar + grid placeholder for a catalog page's results area. */
export function CatalogSkeleton() {
  return (
    <div className="xl:grid xl:grid-cols-[15rem_1fr] xl:gap-10" aria-busy="true">
      <div className="hidden space-y-6 xl:block">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="space-y-3">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-4 w-28" />
          </div>
        ))}
      </div>
      <div className="space-y-8">
        <div className="flex items-center justify-between">
          <Skeleton className="h-10 w-28" />
          <Skeleton className="h-10 w-44" />
        </div>
        <ProductGridSkeleton />
      </div>
    </div>
  );
}
