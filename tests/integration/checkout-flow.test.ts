import { describe, expect, it } from "vitest";

import { getCartSnapshot } from "@/lib/cart/snapshot";
import { prisma } from "@/lib/db/prisma";
import { applyCartDiscount, setCartItemQuantity } from "@/lib/services/cart";
import { createOrderFromCart } from "@/lib/services/checkout";
import { releaseExpiredCheckouts } from "@/lib/services/maintenance";
import { cancelOrder } from "@/lib/services/orders";
import { setSetting } from "@/lib/services/settings";

import { cartWith, createProduct, testAddress, variantState } from "./factories";

async function configureStore() {
  await setSetting("shipping", {
    currency: "USD",
    methods: [
      { code: "standard", name: "Standard", price: 800, minDays: 3, maxDays: 7, countries: ["US"] },
      { code: "express", name: "Express", price: 2000, minDays: 1, maxDays: 3, countries: ["US"] },
      {
        code: "intl",
        name: "International",
        price: 2500,
        minDays: 6,
        maxDays: 12,
        countries: ["CA"],
      },
    ],
    freeShippingThreshold: 15_000,
    freeShippingMethodCode: "standard",
    allowedCountries: ["US", "CA"],
  });
  await setSetting("tax", {
    enabled: true,
    rateBps: 800,
    label: "Tax",
    applyToShipping: false,
    rates: [
      { country: "US", region: "NY", rateBps: 888 },
      { country: "CA", rateBps: 500 },
    ],
  });
}

let keySequence = 0;
const key = () => `flow-key-${(keySequence += 1)}-${Date.now()}`;

const canada = { ...testAddress, country: "CA", region: "ON", postalCode: "M5V 2T6" };

describe("checkout rules", () => {
  it("applies destination tax and stores contact phone and payment choice", async () => {
    await configureStore();
    const product = await createProduct({ basePrice: 5000, variants: [{ stock: 5 }] });
    const cart = await cartWith([{ variantId: product.variants[0]?.id ?? "", quantity: 2 }]);

    const order = await createOrderFromCart({
      cartToken: cart.token,
      idempotencyKey: key(),
      email: "ny@example.com",
      phone: "+1 212 555 0100",
      shippingAddress: testAddress, // NY
      shippingMethodCode: "express",
      paymentProvider: "PAYPAL",
    });
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row).toMatchObject({
      subtotal: 10_000,
      shippingTotal: 2000,
      taxRateBps: 888,
      taxTotal: 888,
      total: 12_888,
      phone: "+1 212 555 0100",
      paymentProvider: "PAYPAL",
      shippingMethodName: "Express",
    });
  });

  it("only accepts shipping methods that serve the address", async () => {
    await configureStore();
    const product = await createProduct({ variants: [{ stock: 5 }] });
    const cart = await cartWith([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    const base = { cartToken: cart.token, email: "ca@example.com", shippingAddress: canada };

    await expect(
      createOrderFromCart({ ...base, idempotencyKey: key(), shippingMethodCode: "standard" }),
    ).rejects.toMatchObject({ code: "VALIDATION", details: { field: "shippingMethodCode" } });

    const order = await createOrderFromCart({
      ...base,
      idempotencyKey: key(),
      shippingMethodCode: "intl",
    });
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row).toMatchObject({ shippingTotal: 2500, taxRateBps: 500, taxTotal: 250 });
  });

  it("rejects countries we don't ship to and payment methods that are switched off", async () => {
    await configureStore();
    await setSetting("payments", { providers: ["STRIPE"] });
    const product = await createProduct({ variants: [{ stock: 5 }] });
    const cart = await cartWith([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);

    await expect(
      createOrderFromCart({
        cartToken: cart.token,
        idempotencyKey: key(),
        email: "fr@example.com",
        shippingAddress: { ...testAddress, country: "FR", region: "", postalCode: "75001" },
        shippingMethodCode: "standard",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION", details: { field: "shippingAddress.country" } });

    await expect(
      createOrderFromCart({
        cartToken: cart.token,
        idempotencyKey: key(),
        email: "pp@example.com",
        shippingAddress: testAddress,
        shippingMethodCode: "standard",
        paymentProvider: "PAYPAL",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION", details: { field: "paymentProvider" } });

    // Nothing was held by the rejected attempts.
    expect(await variantState(product.variants[0]?.id ?? "")).toMatchObject({ reservedStock: 0 });
  });

  it("re-quotes from the database at submit time, ignoring anything the browser saw", async () => {
    await configureStore();
    const product = await createProduct({ basePrice: 5000, variants: [{ stock: 5 }] });
    const cart = await cartWith([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    const before = await getCartSnapshot(cart.token);
    expect(before.subtotal).toBe(5000);

    // The price changes after the shopper loaded checkout.
    await prisma.product.update({ where: { id: product.id }, data: { basePrice: 6500 } });
    const order = await createOrderFromCart({
      cartToken: cart.token,
      idempotencyKey: key(),
      email: "price@example.com",
      shippingAddress: testAddress,
      shippingMethodCode: "standard",
    });
    expect(order.total).toBe(6500 + 800 + Math.round(6500 * 0.0888));
  });
});

describe("idempotent attempts", () => {
  it("replays an open attempt but refuses to replay one that has ended", async () => {
    await configureStore();
    const product = await createProduct({ variants: [{ stock: 5 }] });
    const cart = await cartWith([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    const input = {
      cartToken: cart.token,
      idempotencyKey: key(),
      email: "retry@example.com",
      shippingAddress: testAddress,
      shippingMethodCode: "standard",
    };
    const first = await createOrderFromCart(input);
    const retry = await createOrderFromCart(input);
    expect(retry).toMatchObject({ id: first.id, created: false });
    expect(await variantState(product.variants[0]?.id ?? "")).toMatchObject({ reservedStock: 1 });

    await cancelOrder({ orderId: first.id, reason: "test", actor: { actorType: "CUSTOMER" } });
    await expect(createOrderFromCart(input)).rejects.toMatchObject({
      code: "CONFLICT",
      details: { reason: "ATTEMPT_CLOSED" },
    });
  });
});

describe("stock holds", () => {
  it("doesn't flag the shopper's bag because of their own hold, but does for others", async () => {
    await configureStore();
    const product = await createProduct({ variants: [{ stock: 2 }] });
    const variantId = product.variants[0]?.id ?? "";
    const mine = await cartWith([{ variantId, quantity: 2 }]);
    const theirs = await cartWith([{ variantId, quantity: 1 }]);

    await createOrderFromCart({
      cartToken: mine.token,
      idempotencyKey: key(),
      email: "mine@example.com",
      shippingAddress: testAddress,
      shippingMethodCode: "standard",
    });
    expect(await variantState(variantId)).toMatchObject({ stock: 2, reservedStock: 2 });

    const own = await getCartSnapshot(mine.token);
    expect(own.lines[0]).toMatchObject({ issue: null, maxQuantity: 2 });
    expect(own.isPurchasable).toBe(true);
    // Re-setting the same quantity inside the hold is allowed.
    await expect(
      setCartItemQuantity(mine.token, { variantId, quantity: 2 }),
    ).resolves.toMatchObject({
      quantity: 2,
      capped: false,
    });

    const other = await getCartSnapshot(theirs.token);
    expect(other.lines[0]?.issue).toBe("INSUFFICIENT_STOCK");
    await expect(
      createOrderFromCart({
        cartToken: theirs.token,
        idempotencyKey: key(),
        email: "theirs@example.com",
        shippingAddress: testAddress,
        shippingMethodCode: "standard",
      }),
    ).rejects.toMatchObject({ code: "OUT_OF_STOCK" });
  });

  it("releases abandoned checkouts after the hold window", async () => {
    await configureStore();
    const product = await createProduct({ variants: [{ stock: 3 }] });
    const variantId = product.variants[0]?.id ?? "";
    const cart = await cartWith([{ variantId, quantity: 3 }]);
    const order = await createOrderFromCart({
      cartToken: cart.token,
      idempotencyKey: key(),
      email: "slow@example.com",
      shippingAddress: testAddress,
      shippingMethodCode: "standard",
    });

    // Inside the 30-minute window nothing is released.
    expect((await releaseExpiredCheckouts(new Date(Date.now() + 29 * 60_000))).orders).toBe(0);
    expect(await variantState(variantId)).toMatchObject({ reservedStock: 3 });

    const released = await releaseExpiredCheckouts(new Date(Date.now() + 31 * 60_000));
    expect(released.orders).toBe(1);
    expect(await variantState(variantId)).toMatchObject({ stock: 3, reservedStock: 0 });
    const row = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { reservations: true },
    });
    expect(row.status).toBe("CANCELLED");
    expect(row.reservations.every((hold) => hold.status === "EXPIRED")).toBe(true);
    // The bag survives so the shopper can try again.
    expect((await getCartSnapshot(cart.token)).itemCount).toBe(3);
  });
});

describe("cart summary", () => {
  it("shows discounts, free-shipping progress, and destination-specific shipping and tax", async () => {
    await configureStore();
    const product = await createProduct({ basePrice: 6000, variants: [{ stock: 5 }] });
    await prisma.discount.create({
      data: { code: "TEN", type: "PERCENTAGE", value: 10, minimumSubtotal: 10_000 },
    });
    const cart = await cartWith([{ variantId: product.variants[0]?.id ?? "", quantity: 2 }]);
    await applyCartDiscount(cart.token, "ten");

    const estimate = await getCartSnapshot(cart.token);
    expect(estimate).toMatchObject({
      subtotal: 12_000,
      discount: { status: "applied", code: "TEN", amount: 1200 },
      discountTotal: 1200,
      shippingMethodCode: "standard",
      shippingTotal: 800,
      freeShippingRemaining: 15_000 - 10_800,
      taxIsEstimate: true,
      taxTotal: 864,
      total: 10_800 + 800 + 864,
    });

    const toronto = await getCartSnapshot(cart.token, {
      destination: { country: "CA", region: "ON" },
    });
    expect(toronto.shippingMethods.map((method) => method.code)).toEqual(["intl"]);
    expect(toronto).toMatchObject({
      shippingTotal: 2500,
      taxTotal: 540,
      taxIsEstimate: false,
      freeShippingRemaining: null,
    });

    // Dropping below the minimum keeps the code but reports it instead of applying it.
    await setCartItemQuantity(cart.token, {
      variantId: product.variants[0]?.id ?? "",
      quantity: 1,
    });
    const below = await getCartSnapshot(cart.token);
    expect(below.discount).toMatchObject({ status: "rejected", code: "TEN" });
    expect(below.discountTotal).toBe(0);
  });
});
