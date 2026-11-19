import type { Metadata } from "next";

import { BRAND } from "@/lib/brand";
import { CatalogPage } from "@/components/catalog/catalog-page";

export const metadata: Metadata = {
  title: "Sale",
  description: `Reduced ${BRAND.name} tees and hoodies, priced live from current promotions.`,
  alternates: { canonical: "/sale" },
};

export default function SalePage({ searchParams }: PageProps<"/sale">) {
  return (
    <CatalogPage
      title="Sale"
      eyebrow="Reduced, never rushed"
      description="Every price here is calculated live from the original price and any active promotion."
      scope={{ kind: "sale" }}
      searchParams={searchParams}
      basePath="/sale"
      emptyTitle="No sale right now"
      emptyDescription="Nothing is reduced at the moment. Join the newsletter to hear about the next one."
    />
  );
}
