"use client";

import { useEffect, useState } from "react";

import { Container } from "@/components/shared/container";
import { ProductGrid } from "@/components/store/product-grid";
import { getWishlistProductsAction } from "@/lib/actions/catalog";
import type { ProductCard } from "@/lib/services/catalog";
import { useRecentlyViewed, useRecentlyViewedHydrated } from "@/lib/stores/recently-viewed-store";

const SHOWN = 4;

/** Adds the current product to this device's recently viewed list once storage has loaded. */
export function RecordRecentlyViewed({ productId }: { productId: string }) {
  const hydrated = useRecentlyViewedHydrated();
  const record = useRecentlyViewed((state) => state.record);
  useEffect(() => {
    if (hydrated) record(productId);
  }, [hydrated, productId, record]);
  return null;
}

/**
 * Products this device viewed before (excluding the current one). Cards are
 * fetched from the server so prices and availability are current; archived
 * products simply drop out.
 */
export function RecentlyViewed({ excludeId }: { excludeId: string }) {
  const hydrated = useRecentlyViewedHydrated();
  const key = useRecentlyViewed((state) =>
    state.ids
      .filter((id) => id !== excludeId)
      .slice(0, SHOWN * 2)
      .join(","),
  );
  const [result, setResult] = useState<{ key: string; products: ProductCard[] } | null>(null);

  useEffect(() => {
    if (!hydrated || !key) return;
    let cancelled = false;
    getWishlistProductsAction(key.split(","))
      .then((products) => {
        if (!cancelled) setResult({ key, products: products.slice(0, SHOWN) });
      })
      .catch(() => {
        if (!cancelled) setResult({ key, products: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [hydrated, key]);

  const products = key && result?.key === key ? result.products : [];
  if (products.length === 0) return null;

  return (
    <section aria-labelledby="recently-viewed-title" className="border-t border-border py-16">
      <Container>
        <h2 id="recently-viewed-title" className="display mb-8 text-5xl sm:text-6xl">
          Recently viewed
        </h2>
        <ProductGrid products={products} layout="rail" label="Recently viewed products" />
      </Container>
    </section>
  );
}
