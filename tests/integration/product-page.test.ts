import { describe, expect, it } from "vitest";

import { getCartSnapshot } from "@/lib/cart/snapshot";
import { prisma } from "@/lib/db/prisma";
import { addToCart, createCart } from "@/lib/services/cart";
import {
  getLiveVariant,
  getPublishedProductBySlug,
  setProductStatus,
} from "@/lib/services/catalog";
import { DomainError } from "@/lib/services/errors";

import { cartWith, createProduct } from "./factories";

describe("live variant resolution", () => {
  it("returns the SKU, effective price, and stock for a colour + size", async () => {
    const product = await createProduct({
      basePrice: 5000,
      variants: [
        { size: "M", color: "Black", stock: 3 },
        { size: "L", color: "Black", stock: 20, price: 6000 },
      ],
    });
    await prisma.productVariant.update({
      where: { id: product.variants[0]?.id },
      data: { lowStockThreshold: 3 },
    });

    expect(await getLiveVariant({ productId: product.id, color: "Black", size: "M" })).toEqual({
      status: "available",
      variantId: product.variants[0]?.id,
      sku: product.variants[0]?.sku,
      size: "M",
      color: "Black",
      price: 5000,
      compareAtPrice: null,
      available: 3,
      isLowStock: true,
    });
    expect(
      await getLiveVariant({ productId: product.id, color: "Black", size: "L" }),
    ).toMatchObject({
      price: 6000,
      isLowStock: false,
    });
  });

  it("applies active campaigns", async () => {
    const product = await createProduct({
      basePrice: 5000,
      variants: [{ size: "M", color: "Black" }],
    });
    await prisma.promotionCampaign.create({
      data: {
        name: "PDP sale",
        slug: "pdp-sale",
        type: "PERCENTAGE",
        value: 10,
        startsAt: new Date(Date.now() - 60_000),
        products: { create: { productId: product.id } },
      },
    });
    expect(
      await getLiveVariant({ productId: product.id, color: "Black", size: "M" }),
    ).toMatchObject({
      price: 4500,
      compareAtPrice: 5000,
    });
  });

  it("reports sold out from reserved stock, not just on-hand stock", async () => {
    const product = await createProduct({ variants: [{ size: "S", color: "Black", stock: 2 }] });
    await prisma.productVariant.update({
      where: { id: product.variants[0]?.id },
      data: { reservedStock: 2 },
    });
    expect(
      await getLiveVariant({ productId: product.id, color: "Black", size: "S" }),
    ).toMatchObject({
      status: "sold_out",
      available: 0,
    });
  });

  it("rejects combinations that don't exist, inactive variants, and other products' variants", async () => {
    const product = await createProduct({
      variants: [
        { size: "M", color: "Black" },
        { size: "L", color: "Black" },
      ],
    });
    const other = await createProduct({ variants: [{ size: "XL", color: "Cream" }] });
    await prisma.productVariant.update({
      where: { id: product.variants[1]?.id },
      data: { isActive: false },
    });

    for (const input of [
      { productId: product.id, color: "Cream", size: "M" },
      { productId: product.id, color: "Black", size: "L" },
      { productId: product.id, color: "Cream", size: "XL" },
      { productId: other.id, color: "Black", size: "M" },
    ]) {
      expect(await getLiveVariant(input)).toEqual({ status: "unavailable" });
    }
  });
});

describe("product archiving", () => {
  it("hides archived products from the page and live resolution", async () => {
    const product = await createProduct({ variants: [{ size: "M", color: "Black" }] });
    expect(await getPublishedProductBySlug(product.slug)).not.toBeNull();

    await setProductStatus(product.id, "ARCHIVED");

    expect(await getPublishedProductBySlug(product.slug)).toBeNull();
    expect(await getLiveVariant({ productId: product.id, color: "Black", size: "M" })).toEqual({
      status: "unavailable",
    });
  });

  it("refuses to add archived products to a bag", async () => {
    const product = await createProduct({ variants: [{ size: "M", color: "Black" }] });
    await setProductStatus(product.id, "ARCHIVED");
    const cart = await createCart();

    const attempt = addToCart(cart.token, {
      variantId: product.variants[0]?.id ?? "",
      quantity: 1,
    });
    await expect(attempt).rejects.toBeInstanceOf(DomainError);
    await expect(attempt).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });

  it("refuses sold-out variants and caps quantity at available stock", async () => {
    const product = await createProduct({
      variants: [
        { size: "S", color: "Black", stock: 0 },
        { size: "M", color: "Black", stock: 2 },
      ],
    });
    const cart = await createCart();
    await expect(
      addToCart(cart.token, { variantId: product.variants[0]?.id ?? "", quantity: 1 }),
    ).rejects.toMatchObject({ code: "OUT_OF_STOCK" });

    const added = await addToCart(cart.token, {
      variantId: product.variants[1]?.id ?? "",
      quantity: 5,
    });
    expect(added).toMatchObject({ quantity: 2, capped: true });
  });
});

describe("cart snapshot", () => {
  it("prices lines on the server and flags lines that became unavailable", async () => {
    const live = await createProduct({
      basePrice: 4000,
      variants: [{ size: "M", color: "Black", stock: 5 }],
    });
    const archived = await createProduct({
      basePrice: 3000,
      variants: [{ size: "L", color: "Black", stock: 5 }],
    });
    const short = await createProduct({
      basePrice: 2000,
      variants: [{ size: "S", color: "Black", stock: 5 }],
    });
    const cart = await cartWith([
      { variantId: live.variants[0]?.id ?? "", quantity: 2 },
      { variantId: archived.variants[0]?.id ?? "", quantity: 1 },
      { variantId: short.variants[0]?.id ?? "", quantity: 4 },
    ]);
    await setProductStatus(archived.id, "ARCHIVED");
    await prisma.productVariant.update({
      where: { id: short.variants[0]?.id },
      data: { stock: 1 },
    });

    const snapshot = await getCartSnapshot(cart.token);
    const byVariant = new Map(snapshot.lines.map((line) => [line.variantId, line]));

    expect(byVariant.get(live.variants[0]?.id ?? "")).toMatchObject({
      unitPrice: 4000,
      lineTotal: 8000,
      issue: null,
      maxQuantity: 5,
    });
    expect(byVariant.get(archived.variants[0]?.id ?? "")).toMatchObject({
      issue: "UNAVAILABLE",
      maxQuantity: 0,
    });
    expect(byVariant.get(short.variants[0]?.id ?? "")).toMatchObject({
      issue: "INSUFFICIENT_STOCK",
      maxQuantity: 1,
    });
    expect(snapshot.isPurchasable).toBe(false);
    expect(snapshot.itemCount).toBe(7);
  });

  it("returns an empty snapshot for unknown tokens", async () => {
    const snapshot = await getCartSnapshot("not-a-real-cart-token-123");
    expect(snapshot).toMatchObject({ itemCount: 0, lines: [], subtotal: 0 });
  });
});
