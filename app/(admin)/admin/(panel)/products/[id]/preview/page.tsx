import { Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ProductDetails } from "@/components/product/product-details";
import { ProductView } from "@/components/product/product-view";
import { Button } from "@/components/ui/button";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { toClientVariant } from "@/lib/catalog/variants";
import { getProductDetailForPreview } from "@/lib/services/catalog";
import { getPublishedPage } from "@/lib/services/content";
import { getSettings } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Preview product" };

async function load(id: string) {
  await requireAdmin();
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return null;
  const [product, settings, returnsPage] = await Promise.all([
    getProductDetailForPreview(id),
    getSettings(["shipping", "checkout"] as const),
    getPublishedPage("returns"),
  ]);
  if (!product) return null;
  return {
    product,
    shipping: settings.shipping,
    maxQuantityPerLine: settings.checkout.maxQuantityPerLine,
    returns: returnsPage
      ? { excerpt: returnsPage.excerpt, href: `/pages/${returnsPage.slug}` }
      : null,
  };
}

/**
 * Renders the product exactly as the store would, for any status. Prices
 * include active campaigns and scheduled sales as of right now.
 */
export default async function ProductPreviewPage({
  params,
}: PageProps<"/admin/products/[id]/preview">) {
  await requireAdminPage();
  const data = await load((await params).id);
  if (!data) notFound();
  const { product, shipping, returns, maxQuantityPerLine } = data;
  const variants = product.variants.map((variant) => toClientVariant(variant, maxQuantityPerLine));
  const images = product.images.map((image) => ({
    id: image.id,
    url: image.mediaAsset.url,
    alt: image.alt,
    width: image.mediaAsset.width ?? 1600,
    height: image.mediaAsset.height ?? 2000,
    type: image.type,
    color: image.color,
  }));

  return (
    <div className="space-y-4">
      <div
        className="flex flex-wrap items-center justify-between gap-2 border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning"
        role="note"
      >
        <span>
          Preview ·{" "}
          {product.status === "PUBLISHED"
            ? "live in the store"
            : `${product.status.toLowerCase()}, not visible to shoppers`}
          {variants.length === 0 ? " · no active variants" : ""}
        </span>
        <Button asChild variant="outline" size="xs">
          <Link href={`/admin/products/${product.id}/edit`}>
            <Pencil aria-hidden="true" data-icon="inline-start" /> Back to editor
          </Link>
        </Button>
      </div>
      <div className="bg-background">
        <ProductView
          preview
          productId={product.id}
          productName={product.name}
          currency={product.currency}
          variants={variants}
          images={images}
          maxQuantityPerLine={maxQuantityPerLine}
          sizeGuide={product.sizeGuide}
          header={<h1 className="display text-[clamp(2.5rem,5vw,4rem)]">{product.name}</h1>}
          intro={
            <p className="text-sm leading-relaxed text-muted-foreground">
              {product.shortDescription}
            </p>
          }
        >
          <ProductDetails
            product={product}
            sizeGuide={product.sizeGuide}
            shipping={shipping}
            returns={returns}
          />
        </ProductView>
      </div>
    </div>
  );
}
