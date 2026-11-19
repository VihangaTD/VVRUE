import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.5", "user-agent": "vitest" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));

import { prisma } from "@/lib/db/prisma";
import { subscribeToNewsletterAction } from "@/lib/actions/newsletter";
import { getProductCardsByIds, listPublishedProducts } from "@/lib/services/catalog";
import { getBestSellerProducts, rankProductsBySales } from "@/lib/services/merchandising";
import { subscribeToNewsletter } from "@/lib/services/newsletter";
import { getStoreReviewSummary, listRecentApprovedReviews } from "@/lib/services/reviews";
import { markOrderPaid, recordPaymentAttempt } from "@/lib/services/orders";

import { createProduct, placeOrder } from "./factories";

async function sell(variantId: string, quantity: number, email = "buyer@example.com") {
  const order = await placeOrder([{ variantId, quantity }], { email });
  await recordPaymentAttempt({
    orderId: order.id,
    provider: "STRIPE",
    providerReference: `cs_${order.id}`,
  });
  await markOrderPaid({
    provider: "STRIPE",
    providerReference: `cs_${order.id}`,
    amount: order.total,
    currency: "USD",
  });
  return order;
}

describe("best sellers", () => {
  it("ranks by units sold in paid orders and ignores unpaid ones", async () => {
    const a = await createProduct({ variants: [{ stock: 20 }] });
    const b = await createProduct({ variants: [{ stock: 20 }] });
    const c = await createProduct({ variants: [{ stock: 20 }] });
    await sell(a.variants[0]?.id ?? "", 1);
    await sell(b.variants[0]?.id ?? "", 3);
    await placeOrder([{ variantId: c.variants[0]?.id ?? "", quantity: 10 }]); // unpaid

    const ranked = await rankProductsBySales({ windowDays: 30, limit: 10 });
    expect(ranked).toEqual([
      { productId: b.id, unitsSold: 3 },
      { productId: a.id, unitsSold: 1 },
    ]);

    const best = await getBestSellerProducts({ limit: 2, fallback: "none" });
    expect(best).toMatchObject({ source: "sales" });
    expect(best.items.map((item) => item.id)).toEqual([b.id, a.id]);
  });

  it("tops up thin sales data with the configured fallback, without duplicates", async () => {
    const sold = await createProduct({ variants: [{ stock: 5 }] });
    const flagged = await createProduct();
    await prisma.product.update({ where: { id: flagged.id }, data: { isBestSeller: true } });
    await sell(sold.variants[0]?.id ?? "", 1);

    const best = await getBestSellerProducts({ limit: 4, fallback: "flagged" });
    expect(best.source).toBe("mixed");
    expect(best.items.map((item) => item.id)).toEqual([sold.id, flagged.id]);

    const empty = await getBestSellerProducts({
      limit: 4,
      windowDays: 1,
      fallback: "none",
      now: new Date(Date.now() + 10 * 86_400_000),
    });
    expect(empty).toEqual({ items: [], source: "empty" });
  });

  it("excludes archived products even if they sold well", async () => {
    const archived = await createProduct({ variants: [{ stock: 10 }] });
    await sell(archived.variants[0]?.id ?? "", 5);
    await prisma.product.update({ where: { id: archived.id }, data: { status: "ARCHIVED" } });
    const best = await getBestSellerProducts({ limit: 3, fallback: "none" });
    expect(best.items).toHaveLength(0);
  });
});

describe("sale listing", () => {
  it("includes compare-at and campaign reductions, excludes full price", async () => {
    const compareAt = await createProduct({ basePrice: 4000, compareAtPrice: 5000 });
    const campaign = await createProduct({ basePrice: 4000 });
    const fullPrice = await createProduct({ basePrice: 4000 });
    const notReduced = await createProduct({ basePrice: 4000, compareAtPrice: 4000 });
    await prisma.promotionCampaign.create({
      data: {
        name: "Sale",
        slug: "sale",
        type: "PERCENTAGE",
        value: 25,
        startsAt: new Date(Date.now() - 60_000),
        products: { create: { productId: campaign.id } },
      },
    });

    const result = await listPublishedProducts({ onSale: true });
    const ids = result.items.map((item) => item.id).sort();
    expect(ids).toEqual([compareAt.id, campaign.id].sort());
    expect(ids).not.toContain(fullPrice.id);
    expect(ids).not.toContain(notReduced.id);
    expect(result.items.find((item) => item.id === campaign.id)).toMatchObject({
      priceMin: 3000,
      compareAtPrice: 4000,
    });
  });

  it("returns cards by id in the requested order", async () => {
    const first = await createProduct();
    const second = await createProduct();
    const cards = await getProductCardsByIds([second.id, "missing", first.id]);
    expect(cards.map((card) => card.id)).toEqual([second.id, first.id]);
  });
});

describe("store reviews", () => {
  it("lists approved reviews only and summarises every approved review", async () => {
    const product = await createProduct();
    await prisma.customerReview.createMany({
      data: [
        {
          productId: product.id,
          authorName: "A",
          email: "a@example.com",
          rating: 5,
          body: "Great heavy tee.",
          status: "APPROVED",
        },
        {
          productId: product.id,
          authorName: "B",
          email: "b@example.com",
          rating: 2,
          body: "Too boxy for me.",
          status: "APPROVED",
        },
        {
          productId: product.id,
          authorName: "C",
          email: "c@example.com",
          rating: 1,
          body: "Pending review.",
          status: "PENDING",
        },
      ],
    });
    expect(await listRecentApprovedReviews({ limit: 10 })).toHaveLength(2);
    expect(await listRecentApprovedReviews({ limit: 10, minRating: 4 })).toHaveLength(1);
    // The summary is never filtered by the display threshold.
    expect(await getStoreReviewSummary()).toEqual({ count: 2, average: 3.5 });
  });
});

describe("newsletter signup", () => {
  it("throttles repeat confirmation requests for the same address", async () => {
    const first = await subscribeToNewsletter("fan@example.com", "homepage", {
      consentVersion: "test-v1",
    });
    expect(first.status).toBe("confirmation_required");
    expect(
      await subscribeToNewsletter("fan@example.com", "homepage", { consentVersion: "test-v1" }),
    ).toEqual({
      status: "recently_requested",
    });
  });

  it("reports an honest error when email isn't configured (non-development) and logs the failure", async () => {
    const form = new FormData();
    form.set("email", "new.fan@example.com");
    form.set("source", "homepage");
    form.set("consent", "yes");
    const result = await subscribeToNewsletterAction({ status: "idle" }, form);

    expect(result.status).toBe("error");
    const subscriber = await prisma.newsletterSubscriber.findUniqueOrThrow({
      where: { email: "new.fan@example.com" },
    });
    expect(subscriber.status).toBe("PENDING");
    const event = await prisma.emailEvent.findFirstOrThrow({
      where: { subscriberId: subscriber.id },
    });
    expect(event).toMatchObject({ status: "FAILED", template: "newsletter-confirm" });
  });

  it("never subscribes without the consent box ticked", async () => {
    const form = new FormData();
    form.set("email", "no.consent@example.com");
    const result = await subscribeToNewsletterAction({ status: "idle" }, form);
    expect(result).toMatchObject({ status: "error", consentError: expect.any(String) });
    expect(
      await prisma.newsletterSubscriber.count({ where: { email: "no.consent@example.com" } }),
    ).toBe(0);
  });

  it("validates input and silently drops honeypot submissions", async () => {
    const invalid = new FormData();
    invalid.set("email", "not-an-email");
    expect((await subscribeToNewsletterAction({ status: "idle" }, invalid)).status).toBe("error");

    const bot = new FormData();
    bot.set("email", "bot@example.com");
    bot.set("consent", "yes");
    bot.set("company", "Spam Inc");
    expect((await subscribeToNewsletterAction({ status: "idle" }, bot)).status).toBe("success");
    expect(await prisma.newsletterSubscriber.count({ where: { email: "bot@example.com" } })).toBe(
      0,
    );
  });
});

describe("proxy slug registry", () => {
  it("knows published slugs and refreshes after the TTL", async () => {
    const { resetSlugRegistry, slugExists } = await import("@/lib/storefront/slug-registry");
    resetSlugRegistry();
    const product = await createProduct();
    const now = Date.now();
    expect(await slugExists("products", product.slug, now)).toBe(true);
    expect(await slugExists("products", "nope", now)).toBe(false);

    const draft = await createProduct({ status: "DRAFT" });
    expect(await slugExists("products", draft.slug, now + 1_000)).toBe(false);
    await prisma.product.update({ where: { id: draft.id }, data: { status: "PUBLISHED" } });
    // Still cached within the TTL…
    expect(await slugExists("products", draft.slug, now + 2_000)).toBe(false);
    // …and picked up once it expires.
    expect(await slugExists("products", draft.slug, now + 60_000)).toBe(true);
  });
});
