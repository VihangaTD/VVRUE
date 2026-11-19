import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CatalogPage } from "@/components/catalog/catalog-page";
import { breadcrumbJsonLd } from "@/components/seo/breadcrumbs";
import { JsonLd } from "@/components/seo/json-ld";
import { atLeastOne, getCollectionPage, getCollectionPageSlugs } from "@/lib/storefront/catalog";

export async function generateStaticParams() {
  return atLeastOne(
    (await getCollectionPageSlugs()).map((slug) => ({ slug })),
    { slug: "__none__" },
  );
}

export async function generateMetadata({
  params,
}: PageProps<"/collections/[slug]">): Promise<Metadata> {
  const page = await getCollectionPage((await params).slug);
  if (!page) return {};
  return {
    title: page.seoTitle ?? page.name,
    description: page.seoDescription ?? page.description ?? undefined,
    alternates: { canonical: `/collections/${page.slug}` },
    openGraph: {
      type: "website",
      url: `/collections/${page.slug}`,
      title: page.seoTitle ?? page.name,
      ...(page.image ? { images: [{ url: page.image.url, alt: page.name }] } : {}),
    },
  };
}

// Unknown slugs get a real HTTP 404 from proxy.ts before this page renders;
// notFound() below remains as a safety net (soft 404 with noindex).
export default async function CollectionPage({
  params,
  searchParams,
}: PageProps<"/collections/[slug]">) {
  const page = await getCollectionPage((await params).slug);
  if (!page) notFound();

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", href: "/" },
          {
            name: page.kind === "category" ? "Shop" : "Collections",
            href: page.kind === "category" ? "/shop" : "/collections",
          },
          { name: page.name, href: `/collections/${page.slug}` },
        ])}
      />
      <CatalogPage
        title={page.name}
        eyebrow={page.kind === "category" ? "Shop by category" : "Collection"}
        description={page.description}
        image={page.image}
        scope={
          page.kind === "category"
            ? { kind: "category", slug: page.slug }
            : { kind: "collection", slug: page.slug }
        }
        hiddenGroups={page.kind === "category" ? ["categories"] : []}
        searchParams={searchParams}
        basePath={`/collections/${page.slug}`}
      />
    </>
  );
}
