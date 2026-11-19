import type { Metadata } from "next";

import { BRAND } from "@/lib/brand";
import { CatalogPage } from "@/components/catalog/catalog-page";

export const metadata: Metadata = {
  title: "Best sellers",
  description: `The ${BRAND.name} pieces customers buy most, ranked by real sales.`,
  alternates: { canonical: "/best-sellers" },
};

export default function BestSellersPage({ searchParams }: PageProps<"/best-sellers">) {
  return (
    <CatalogPage
      title="Best sellers"
      eyebrow="Ranked by what actually sells"
      description="Ordered by units sold in paid orders, with merchant picks where sales are still building."
      scope={{ kind: "best" }}
      searchParams={searchParams}
      basePath="/best-sellers"
      defaultSort="best-selling"
      emptyTitle="No best sellers yet"
      emptyDescription="Once orders start coming in, the most-bought pieces will show up here."
    />
  );
}
