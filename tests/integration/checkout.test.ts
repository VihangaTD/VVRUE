import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/prisma";
import { applyCartDiscount, setCartItemQuantity } from "@/lib/services/cart";
import { buildQuote, createOrderFromCart } from "@/lib/services/checkout";
import { isDomainError } from "@/lib/services/errors";
import { adjustStock } from "@/lib/services/inventory";

import { cartWith, createProduct, placeOrder, testAddress, variantState } from "./factories";

describe("server-side pricing", () => {
  it("prices from the database: variant overrides and active campaigns", async () => {
    const product = await createProduct({
      basePrice: 5000,
      variants: [{ stock: 5 }, { stock: 5, price: 6000 }],
    });
    const [base, override] = product.variants;
    if (!base || !override) throw new Error("fixture");

    await prisma.promotionCampaign.create({
      data: {
        name: "Test sale",
        slug: "test-sale",
        type: "PERCENTAGE",
        value: 20,
        startsAt: new Date(Date.now() - 60_000),
        products: { create: { productId: product.id } },
      },
    });

    const quote = await buildQuote({
      lines: [
        { variantId: base.id, quantity: 1 },
        { variantId: override.id, quantity: 2 },
      ],
      currency: "USD",
    });
    expect(quote.lines.map((line) => [line.unitPrice, line.compareAtPrice])).toEqual([
      [4000, 5000],
      [4800, 6000],
    ]);
    expect(quote.totals.subtotal).toBe(4000 + 9600);
    expect(quote.isPurchasable).toBe(true);
  });

  it("ignores expired campaigns and flags unavailable lines", async () => {
    const product = await createProduct({ basePrice: 5000, variants: [{ stock: 1 }] });
    const draft = await createProduct({ status: "DRAFT" });
    await prisma.promotionCampaign.create({
      data: {
        name: "Old",
        slug: "old",
        type: "PERCENTAGE",
        value: 50,
        startsAt: new Date(Date.now() - 10 * 86_400_000),
        endsAt: new Date(Date.now() - 86_400_000),
        products: { create: { productId: product.id } },
      },
    });
    const quote = await buildQuote({
      lines: [
        { variantId: product.variants[0]?.id ?? "", quantity: 3 },
        { variantId: draft.variants[0]?.id ?? "", quantity: 1 },
      ],
      currency: "USD",
    });
    expect(quote.lines[0]).toMatchObject({ unitPrice: 5000, issue: "INSUFFICIENT_STOCK" });
    expect(quote.lines[1]?.issue).toBe("UNAVAILABLE");
    expect(quote.isPurchasable).toBe(false);
    expect(quote.totals.subtotal).toBe(0);
  });
});

describe("cart", () => {
  it("caps quantities at available stock and rejects unpublished products", async () => {
    const product = await createProduct({ variants: [{ stock: 2 }] });
    const draft = await createProduct({ status: "DRAFT" });
    const cart = await cartWith([]);

    const result = await setCartItemQuantity(cart.token, {
      variantId: product.variants[0]?.id ?? "",
      quantity: 5,
    });
    expect(result).toMatchObject({ quantity: 2, capped: true });

    await expect(
      setCartItemQuantity(cart.token, { variantId: draft.variants[0]?.id ?? "", quantity: 1 }),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });

  it("validates discount codes before saving them", async () => {
    const product = await createProduct({ basePrice: 3000 });
    await prisma.discount.create({
      data: { code: "BIG50", type: "PERCENTAGE", value: 50, minimumSubtotal: 10_000 },
    });
    const cart = await cartWith([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);

    await expect(applyCartDiscount(cart.token, "nope")).rejects.toMatchObject({
      code: "INVALID_DISCOUNT",
    });
    await expect(applyCartDiscount(cart.token, "big50")).rejects.toMatchObject({
      details: { reason: "MINIMUM_NOT_MET" },
    });
  });
});

describe("createOrderFromCart", () => {
  it("snapshots lines, reserves stock, and starts order numbers at 1001", async () => {
    const product = await createProduct({ basePrice: 4800, variants: [{ stock: 5 }] });
    const variantId = product.variants[0]?.id ?? "";

    const order = await placeOrder([{ variantId, quantity: 2 }]);
    expect(order.orderNumber).toBe(1001);

    const saved = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: true, addresses: true, statusHistory: true, reservations: true },
    });
    expect(saved).toMatchObject({
      status: "PENDING",
      paymentStatus: "UNPAID",
      fulfillmentStatus: "UNFULFILLED",
      subtotal: 9600,
      shippingTotal: 800,
      total: 10_400,
    });
    expect(saved.items[0]).toMatchObject({
      productName: product.name,
      unitPrice: 4800,
      quantity: 2,
      lineTotal: 9600,
    });
    expect(saved.addresses.map((address) => address.type).sort()).toEqual(["BILLING", "SHIPPING"]);
    expect(saved.reservations).toHaveLength(1);
    expect(await variantState(variantId)).toEqual({ stock: 5, reservedStock: 2 });

    // Snapshots survive later catalog edits.
    await prisma.product.update({
      where: { id: product.id },
      data: { name: "Renamed", basePrice: 9999 },
    });
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
    expect(item).toMatchObject({ productName: product.name, unitPrice: 4800 });
  });

  it("is idempotent: a retried request returns the same order and reserves once", async () => {
    const product = await createProduct({ variants: [{ stock: 5 }] });
    const variantId = product.variants[0]?.id ?? "";
    const cart = await cartWith([{ variantId, quantity: 1 }]);
    const input = {
      cartToken: cart.token,
      idempotencyKey: "retry-key-0000000001",
      email: "retry@example.com",
      shippingAddress: testAddress,
      shippingMethodCode: "standard",
    };

    const [first, second] = await Promise.all([
      createOrderFromCart(input),
      createOrderFromCart(input),
    ]);
    const third = await createOrderFromCart(input);

    expect(new Set([first.id, second.id, third.id]).size).toBe(1);
    expect([first.created, second.created].filter(Boolean)).toHaveLength(1);
    expect(third.created).toBe(false);
    expect(await prisma.order.count()).toBe(1);
    expect(await variantState(variantId)).toEqual({ stock: 5, reservedStock: 1 });
  });

  it("never oversells the last unit under concurrent checkouts", async () => {
    const product = await createProduct({ variants: [{ stock: 1 }] });
    const variantId = product.variants[0]?.id ?? "";
    const carts = await Promise.all([1, 2, 3].map(() => cartWith([{ variantId, quantity: 1 }])));

    const results = await Promise.allSettled(
      carts.map((cart, index) =>
        createOrderFromCart({
          cartToken: cart.token,
          idempotencyKey: `race-key-00000000${index}`,
          email: `racer${index}@example.com`,
          shippingAddress: testAddress,
          shippingMethodCode: "standard",
        }),
      ),
    );

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    for (const failure of rejected) {
      expect(isDomainError(failure.reason, "OUT_OF_STOCK")).toBe(true);
    }
    expect(await variantState(variantId)).toEqual({ stock: 1, reservedStock: 1 });
  });

  it("enforces discount usage limits atomically", async () => {
    const product = await createProduct({ basePrice: 5000, variants: [{ stock: 10 }] });
    const variantId = product.variants[0]?.id ?? "";
    await prisma.discount.create({
      data: { code: "ONCE", type: "PERCENTAGE", value: 10, usageLimit: 1 },
    });

    const results = await Promise.allSettled(
      [1, 2].map((n) =>
        placeOrder([{ variantId, quantity: 1 }], {
          discountCode: "ONCE",
          email: `d${n}@example.com`,
        }),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const discount = await prisma.discount.findUniqueOrThrow({ where: { code: "ONCE" } });
    expect(discount.usageCount).toBe(1);
    expect(await prisma.discountRedemption.count()).toBe(1);
  });

  it("enforces per-customer limits and records the redemption amount", async () => {
    const product = await createProduct({ basePrice: 5000, variants: [{ stock: 10 }] });
    const variantId = product.variants[0]?.id ?? "";
    await prisma.discount.create({
      data: { code: "FIRST", type: "PERCENTAGE", value: 10, perCustomerLimit: 1 },
    });

    const order = await placeOrder([{ variantId, quantity: 2 }], {
      discountCode: "FIRST",
      email: "loyal@example.com",
    });
    const redemption = await prisma.discountRedemption.findFirstOrThrow({
      where: { orderId: order.id },
    });
    expect(redemption.amount).toBe(1000);

    await expect(
      placeOrder([{ variantId, quantity: 1 }], {
        discountCode: "FIRST",
        email: "LOYAL@example.com",
      }),
    ).rejects.toMatchObject({
      code: "INVALID_DISCOUNT",
      details: { reason: "CUSTOMER_LIMIT_REACHED" },
    });
  });

  it("replaces a previous pending checkout from the same cart and frees its stock", async () => {
    const product = await createProduct({ variants: [{ stock: 3 }] });
    const variantId = product.variants[0]?.id ?? "";
    const cart = await cartWith([{ variantId, quantity: 2 }]);
    const base = {
      cartToken: cart.token,
      email: "again@example.com",
      shippingAddress: testAddress,
      shippingMethodCode: "standard",
    };

    const first = await createOrderFromCart({ ...base, idempotencyKey: "attempt-one-00000001" });
    const second = await createOrderFromCart({ ...base, idempotencyKey: "attempt-two-00000002" });

    expect(second.id).not.toBe(first.id);
    const old = await prisma.order.findUniqueOrThrow({ where: { id: first.id } });
    expect(old).toMatchObject({ status: "CANCELLED", cartId: null });
    expect(await variantState(variantId)).toEqual({ stock: 3, reservedStock: 2 });
  });

  it("rejects disallowed countries and unknown shipping methods", async () => {
    const product = await createProduct();
    const cart = await cartWith([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    const base = { cartToken: cart.token, email: "x@example.com", shippingMethodCode: "standard" };

    await expect(
      createOrderFromCart({
        ...base,
        idempotencyKey: "country-key-000001",
        shippingAddress: { ...testAddress, country: "FR" },
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      createOrderFromCart({
        ...base,
        idempotencyKey: "method-key-0000001",
        shippingAddress: testAddress,
        shippingMethodCode: "teleport",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("inventory ledger", () => {
  it("writes a ledger row per change and refuses to drop below reserved stock", async () => {
    const product = await createProduct({ variants: [{ stock: 4 }] });
    const variantId = product.variants[0]?.id ?? "";
    await placeOrder([{ variantId, quantity: 3 }]);

    const restock = await adjustStock({ variantId, delta: 6, reason: "RESTOCK" });
    expect(restock.stockAfter).toBe(10);
    await expect(adjustStock({ variantId, delta: -8, reason: "DAMAGE" })).rejects.toMatchObject({
      code: "CONFLICT",
    });

    const ledger = await prisma.inventoryAdjustment.aggregate({
      where: { variantId },
      _sum: { delta: true },
    });
    expect(ledger._sum.delta).toBe((await variantState(variantId)).stock);
  });
});
