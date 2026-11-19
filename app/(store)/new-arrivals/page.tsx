import type { Metadata } from "next";

import { BRAND } from "@/lib/brand";
import { CatalogPage } from "@/components/catalog/catalog-page";

export const metadata: Metadata = {
  title: "New arrivals",
  description: `The latest ${BRAND.name} drops, newest first.`,
  alternates: { canonical: "/new-arrivals" },
};

export default function NewArrivalsPage({ searchParams }: PageProps<"/new-arrivals">) {
  return (
    <CatalogPage
      title="New arrivals"
      eyebrow="Fresh off the rail"
      description="Pieces flagged as new plus everything released in the last 60 days."
      scope={{ kind: "new" }}
      searchParams={searchParams}
      basePath="/new-arrivals"
      defaultSort="newest"
      emptyTitle="No new arrivals"
      emptyDescription="Nothing new right now. The next drop is on its way."
    />
  );
}
