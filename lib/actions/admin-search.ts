"use server";

import { z } from "zod";

import { adminAction } from "@/lib/auth/admin-action";
import { prisma } from "@/lib/db/prisma";

/** Command-palette search across products (name/SKU) and media (alt/filename). */
export const adminSearchAction = adminAction(
  z.object({ q: z.string().trim().min(2).max(80) }),
  async ({ q }) => {
    const [products, media] = await Promise.all([
      prisma.product.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { slug: { contains: q, mode: "insensitive" } },
            { variants: { some: { sku: { contains: q, mode: "insensitive" } } } },
          ],
        },
        orderBy: { updatedAt: "desc" },
        take: 6,
        select: { id: true, name: true, status: true },
      }),
      prisma.mediaAsset.findMany({
        where: {
          OR: [
            { alt: { contains: q, mode: "insensitive" } },
            { originalFilename: { contains: q, mode: "insensitive" } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { id: true, alt: true, originalFilename: true, storageKey: true, status: true },
      }),
    ]);
    return {
      products: products.map((product) => ({
        id: product.id,
        label: product.name,
        detail: product.status.toLowerCase(),
        href: `/admin/products/${product.id}/edit`,
      })),
      media: media.map((asset) => ({
        id: asset.id,
        label: asset.alt || asset.originalFilename || asset.storageKey,
        detail: asset.status === "ARCHIVED" ? "archived" : (asset.originalFilename ?? ""),
        href: `/admin/media?asset=${asset.id}${asset.status === "ARCHIVED" ? "&status=ARCHIVED" : ""}`,
      })),
    };
  },
);
