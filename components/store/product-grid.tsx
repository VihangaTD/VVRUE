import { StaggerGroup, StaggerItem } from "@/components/animations/stagger";
import { ProductCard } from "@/components/store/product-card";
import type { ProductCard as ProductCardData } from "@/lib/services/catalog";
import { cn } from "@/lib/utils";

/**
 * Product grid. On phones a `rail` becomes a swipeable scroll-snap row
 * (native scrolling, no JS); from `lg` everything is a 4-column grid.
 */
export function ProductGrid({
  products,
  layout = "grid",
  label,
  priorityCount = 0,
  preferredColors,
}: {
  products: ProductCardData[];
  layout?: "grid" | "rail";
  label: string;
  priorityCount?: number;
  preferredColors?: readonly string[];
}) {
  const rail = layout === "rail";
  return (
    <StaggerGroup
      aria-label={label}
      className={cn(
        rail
          ? "-mx-4 grid snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] auto-cols-[72%] grid-flow-col gap-4 overflow-x-auto overscroll-x-contain px-4 pb-2 xs:auto-cols-[46%] sm:-mx-6 sm:scroll-px-6 sm:px-6 md:auto-cols-[31%] lg:mx-0 lg:grid-flow-row lg:grid-cols-4 lg:gap-x-5 lg:gap-y-12 lg:overflow-visible lg:px-0 lg:pb-0"
          : "grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-5 lg:gap-y-12",
      )}
    >
      {products.map((product, index) => (
        <StaggerItem key={product.id} className={cn(rail && "snap-start")}>
          <ProductCard
            product={product}
            priority={index < priorityCount}
            preferredColors={preferredColors}
            sizes={
              rail
                ? "(min-width: 1024px) 25vw, (min-width: 768px) 31vw, (min-width: 416px) 46vw, 72vw"
                : undefined
            }
          />
        </StaggerItem>
      ))}
    </StaggerGroup>
  );
}
