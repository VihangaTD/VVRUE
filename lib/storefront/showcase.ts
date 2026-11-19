import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import type { CartDrawerLine } from "@/components/store/cart/cart-drawer";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { env } from "@/lib/env";
import { prisma } from "@/lib/db/prisma";
import { listCollections, listPublishedProducts } from "@/lib/services/catalog";
import { buildQuote } from "@/lib/services/checkout";

export const isShowcaseEnabled =
  env.NODE_ENV !== "production" || env.ENABLE_DESIGN_SHOWCASE === "1";

/**
 * Real catalog data for the design-system page: product cards from the
 * database and a sample bag priced by the same server quote used at checkout.
 */
export async function getShowcaseData() {
  "use cache";
  cacheLife("hours");
  cacheTag(CACHE_TAGS.products, CACHE_TAGS.collections);

  const [products, collections] = await Promise.all([
    listPublishedProducts({ sort: "featured", pageSize: 8 }),
    listCollections(),
  ]);

  const sampleVariants = await prisma.productVariant.findMany({
    where: {
      isActive: true,
      stock: { gt: 2 },
      product: { status: "PUBLISHED", isActive: true },
    },
    orderBy: [{ product: { isFeatured: "desc" } }, { position: "asc" }],
    distinct: ["productId"],
    take: 2,
    select: { id: true },
  });

  const quote = await buildQuote({
    lines: sampleVariants.map((variant, index) => ({ variantId: variant.id, quantity: index + 1 })),
    currency: products.items[0]?.currency ?? "USD",
  });

  const sampleLines: CartDrawerLine[] = quote.lines.map((line) => ({
    id: line.variantId,
    name: line.productName,
    href: `/products/${line.productSlug}`,
    variantTitle: line.variantTitle,
    imageUrl: line.imageUrl,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    compareAtPrice: line.compareAtPrice,
    lineTotal: line.unitPrice * line.quantity,
    codeDiscount: line.lineDiscount,
  }));

  return {
    products: products.items,
    collections: collections.map((collection) => ({
      slug: collection.slug,
      name: collection.name,
      description: collection.description,
      image: collection.heroImage,
    })),
    sampleBag: {
      lines: sampleLines,
      subtotal: quote.totals.subtotal,
      currency: quote.currency,
      freeShippingThreshold: quote.freeShippingThreshold,
    },
  };
}
