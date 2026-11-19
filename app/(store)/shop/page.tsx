import type { Metadata } from "next";

import { BRAND } from "@/lib/brand";
import { CatalogPage } from "@/components/catalog/catalog-page";

export const metadata: Metadata = {
  title: "Shop all",
  description: `Heavyweight oversized tees and washed hoodies from ${BRAND.name}. Filter by size, colour, fit, and price.`,
  alternates: { canonical: "/shop" },
};

export default function ShopPage({ searchParams }: PageProps<"/shop">) {
  return (
    <CatalogPage
      title="Shop all"
      eyebrow="Vintage streetwear"
      description="Heavyweight tees and washed hoodies, cut oversized and finished to fade well."
      scope={{ kind: "all" }}
      searchParams={searchParams}
      basePath="/shop"
    />
  );
}
