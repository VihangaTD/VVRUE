import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/prisma";
import { getMediaUsage } from "@/lib/services/media";

import { createProduct } from "./factories";

describe("media usage", () => {
  it("lists every place a file is used, with links to its editor", async () => {
    const asset = await prisma.mediaAsset.create({
      data: { provider: "LOCAL", storageKey: "/demo/usage.webp", url: "/demo/usage.webp" },
    });
    expect(await getMediaUsage(asset.id)).toEqual([]);

    const product = await createProduct();
    await prisma.productImage.create({
      data: {
        productId: product.id,
        mediaAssetId: asset.id,
        type: "FRONT",
        alt: "Front",
        position: 0,
      },
    });
    await prisma.homepageSection.create({
      data: { type: "HERO", label: "Hero", mediaAssetId: asset.id, position: 0 },
    });
    await prisma.banner.create({
      data: { placement: "ANNOUNCEMENT_BAR", message: "Drop 02 is live", mediaAssetId: asset.id },
    });

    expect(await getMediaUsage(asset.id)).toEqual([
      { kind: "Product", label: product.name, href: `/admin/products/${product.id}/edit#images` },
      { kind: "Homepage", label: "hero", href: "/admin/content/homepage" },
      { kind: "Banner", label: "Drop 02 is live", href: "/admin/content/announcements" },
    ]);
  });
});
