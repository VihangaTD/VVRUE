import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as EnvModule from "@/lib/env";
import type * as CloudinaryModule from "@/lib/media/cloudinary";
import type * as NextServerModule from "next/server";

/**
 * Reviews (invitation tokens, photos, moderation, listing), wishlist data,
 * and newsletter consent against the real database. Cloudinary is faked.
 */
const h = vi.hoisted(() => ({
  resources: new Map<string, { format: string; bytes: number; resource_type: string }>(),
  destroyed: [] as string[],
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return {
    ...actual,
    env: { ...actual.env, REVIEW_TOKEN_SECRET: "integration-review-token-secret-0123456789" },
  };
});
vi.mock("@/lib/media/cloudinary", async (importOriginal) => {
  const actual = await importOriginal<typeof CloudinaryModule>();
  const config = {
    cloudName: "vv-test",
    apiKey: "key",
    apiSecret: "secret-0123456789",
    rootFolder: "vv",
    apiBaseUrl: "https://api.cloudinary.test",
  };
  return {
    ...actual,
    getCloudinaryConfig: () => config,
    fetchResource: async (_config: unknown, { publicId }: { publicId: string }) => {
      const resource = h.resources.get(publicId);
      return resource
        ? {
            public_id: publicId,
            secure_url: `https://res.cloudinary.com/vv-test/image/upload/${publicId}.${resource.format}`,
            width: 1200,
            height: 1500,
            ...resource,
          }
        : null;
    },
    destroyResource: async (_config: unknown, { publicId }: { publicId: string }) => {
      h.destroyed.push(publicId);
    },
  };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.20", "user-agent": "vitest" }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
  draftMode: async () => ({ isEnabled: false }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServerModule>()),
  connection: async () => {},
}));
vi.mock("next/cache", () => ({
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

const { prisma } = await import("@/lib/db/prisma");
const reviews = await import("@/lib/services/reviews");
const fulfillment = await import("@/lib/services/fulfillment");
const { markOrderPaid, recordPaymentAttempt } = await import("@/lib/services/orders");
const { setSetting } = await import("@/lib/services/settings");
const { getWishlistItems } = await import("@/lib/services/catalog");
const newsletter = await import("@/lib/services/newsletter");
const reviewActions = await import("@/lib/actions/reviews");
const { createProduct, placeOrder } = await import("./factories");

const system = { actorType: "SYSTEM" as const };
const goodReview = {
  rating: 5,
  title: "Heavy and soft",
  body: "The weight is perfect and the wash looks properly vintage.",
  authorName: "Sam D.",
  fitFeedback: "True to size" as const,
};

beforeEach(async () => {
  h.resources.clear();
  h.destroyed.length = 0;
  await setSetting("reviews", {
    acceptReviews: true,
    autoPublishVerified: false,
    showOnProductPages: true,
    sendInvitations: true,
    invitationDelayDays: 7,
    invitationExpiryDays: 60,
  });
});

async function deliveredOrder(options: { products?: number } = {}) {
  const products = await Promise.all(
    Array.from({ length: options.products ?? 1 }, () =>
      createProduct({ basePrice: 4500, variants: [{ stock: 10 }] }),
    ),
  );
  const email = `buyer-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const placed = await placeOrder(
    products.map((product) => ({ variantId: product.variants[0]!.id, quantity: 1 })),
    { email },
  );
  const order = { ...placed, email };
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
  await fulfillment.markProcessing({ orderId: order.id, actor: system });
  await fulfillment.markPacked({ orderId: order.id, actor: system });
  await fulfillment.createShipment({
    orderId: order.id,
    actor: system,
    carrierCode: "ups",
    trackingNumber: `1ZREV${order.orderNumber}`,
  });
  await fulfillment.markShipped({ orderId: order.id, actor: system });
  await fulfillment.markDelivered({ orderId: order.id, actor: system });
  return { order, products };
}

async function invitationFor() {
  const { order, products } = await deliveredOrder();
  const [entry] = await reviews.issueReviewInvitations(order.id);
  return { order, product: products[0]!, token: entry!.token, invitation: entry!.invitation };
}

describe("review invitations", () => {
  it("issues one signed link per purchased product, reused on retries", async () => {
    const { order } = await deliveredOrder({ products: 2 });
    const first = await reviews.issueReviewInvitations(order.id);
    const again = await reviews.issueReviewInvitations(order.id);
    expect(first).toHaveLength(2);
    expect(again.map((entry) => entry.token)).toEqual(first.map((entry) => entry.token));
    expect(first[0]!.token).toMatch(/^[a-z0-9]+\.[A-Za-z0-9_-]{43}$/);
    // Only the id and a nonce are stored: the token itself is never in the database.
    const row = await prisma.reviewInvitation.findUniqueOrThrow({
      where: { id: first[0]!.invitation.id },
    });
    expect(JSON.stringify(row)).not.toContain(first[0]!.token.split(".")[1]);
  });

  it("rejects tampered, expired, used, and undelivered links", async () => {
    const { token, invitation } = await invitationFor();
    expect((await reviews.resolveReviewInvitation(token)).state).toBe("valid");

    const [id, signature] = token.split(".");
    const flipped = `${id}.${signature!.slice(0, -1)}${signature!.endsWith("A") ? "B" : "A"}`;
    expect((await reviews.resolveReviewInvitation(flipped)).state).toBe("invalid");
    expect((await reviews.resolveReviewInvitation("garbage")).state).toBe("invalid");
    expect((await reviews.resolveReviewInvitation(`${id}`)).state).toBe("invalid");

    // Rotating the nonce revokes the old link.
    const other = await invitationFor();
    await prisma.reviewInvitation.update({
      where: { id: other.invitation.id },
      data: { nonce: "rotated-nonce-value" },
    });
    expect((await reviews.resolveReviewInvitation(other.token)).state).toBe("invalid");

    await prisma.reviewInvitation.update({
      where: { id: invitation.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await reviews.resolveReviewInvitation(token)).state).toBe("expired");
    await expect(reviews.submitInvitedReview(token, goodReview)).rejects.toMatchObject({
      message: expect.stringMatching(/expired/),
    });

    // An order that hasn't been delivered (or was returned) can't be reviewed yet.
    const product = await createProduct();
    const pending = await placeOrder([{ variantId: product.variants[0]!.id, quantity: 1 }]);
    const invite = await prisma.reviewInvitation.create({
      data: {
        orderId: pending.id,
        productId: product.id,
        email: "x@example.com",
        nonce: "nonce-for-undelivered",
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const { signReviewToken } = await import("@/lib/reviews/tokens");
    expect(
      (await reviews.resolveReviewInvitation(signReviewToken(invite.id, invite.nonce))).state,
    ).toBe("unavailable");
  });

  it("accepts one verified review per link, even with simultaneous submissions", async () => {
    const { token, order, product } = await invitationFor();
    const attempts = await Promise.allSettled([
      reviews.submitInvitedReview(token, goodReview),
      reviews.submitInvitedReview(token, goodReview),
      reviews.submitInvitedReview(token, goodReview),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    const saved = await prisma.customerReview.findMany({ where: { productId: product.id } });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      status: "PENDING",
      isVerifiedPurchase: true,
      orderId: order.id,
      email: order.email,
      title: "Heavy and soft",
    });
    expect((await reviews.resolveReviewInvitation(token)).state).toBe("used");
    await expect(reviews.submitInvitedReview(token, goodReview)).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("validates and cleans review text; the content can never be edited afterwards", async () => {
    const { token } = await invitationFor();
    await expect(
      reviews.submitInvitedReview(token, { ...goodReview, title: "", body: "Too short" }),
    ).rejects.toBeTruthy();
    await expect(
      reviews.submitInvitedReview(token, { ...goodReview, rating: 6 }),
    ).rejects.toBeTruthy();

    const { review } = await reviews.submitInvitedReview(token, {
      ...goodReview,
      body: "Great fit\u0000\u0007 and <script>alert(1)</script>\n\n\n\nreally soft cotton.",
    });
    // Control characters are stripped; markup is kept as text (rendered escaped, never as HTML).
    expect(review.body).toBe("Great fit and <script>alert(1)</script>\n\nreally soft cotton.");

    await expect(
      prisma.customerReview.update({ where: { id: review.id }, data: { rating: 1 } }),
    ).rejects.toThrow(/immutable/);
    await expect(
      prisma.customerReview.update({ where: { id: review.id }, data: { body: "Edited" } }),
    ).rejects.toThrow(/immutable/);
    // Status changes (moderation) are allowed.
    await prisma.customerReview.update({ where: { id: review.id }, data: { status: "APPROVED" } });
  });

  it("publishes verified reviews straight away when configured", async () => {
    await setSetting("reviews", { acceptReviews: true, autoPublishVerified: true });
    const { token } = await invitationFor();
    const result = await reviews.submitInvitedReview(token, goodReview);
    expect(result).toMatchObject({ published: true, review: { status: "APPROVED" } });
  });
});

describe("review photos", () => {
  it("limits, verifies, and attaches photos to the review", async () => {
    const { token, invitation } = await invitationFor();
    await expect(
      reviews.createReviewPhotoUpload(token, { mimeType: "image/gif", size: 1000 }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/JPG, PNG, or WebP/) });
    await expect(
      reviews.createReviewPhotoUpload(token, { mimeType: "image/jpeg", size: 20 * 1024 * 1024 }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/8 MB/) });

    const tickets = [];
    for (let index = 0; index < 3; index += 1) {
      tickets.push(
        await reviews.createReviewPhotoUpload(token, { mimeType: "image/jpeg", size: 50_000 }),
      );
    }
    expect(tickets[0]!.fields).toMatchObject({ allowed_formats: "jpg,jpeg,png,webp" });
    expect(tickets[0]!.publicId).toMatch(/^vv\/reviews\/[a-f0-9]{24}$/);
    await expect(
      reviews.createReviewPhotoUpload(token, { mimeType: "image/jpeg", size: 50_000 }),
    ).rejects.toMatchObject({ message: expect.stringMatching(/up to 3 photos/) });

    // Not uploaded yet → can't confirm; a disguised file is deleted.
    await expect(reviews.confirmReviewPhoto(token, tickets[0]!.publicId)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    h.resources.set(tickets[0]!.publicId, { format: "jpg", bytes: 50_000, resource_type: "image" });
    h.resources.set(tickets[1]!.publicId, { format: "svg", bytes: 2_000, resource_type: "image" });
    const confirmed = await reviews.confirmReviewPhoto(token, tickets[0]!.publicId);
    expect(confirmed.url).toContain(tickets[0]!.publicId);
    await expect(reviews.confirmReviewPhoto(token, tickets[1]!.publicId)).rejects.toBeTruthy();
    expect(h.destroyed).toContain(tickets[1]!.publicId);

    // Another buyer's link can't touch these photos.
    const other = await invitationFor();
    await expect(
      reviews.confirmReviewPhoto(other.token, tickets[0]!.publicId),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(reviews.removeReviewPhoto(other.token, confirmed.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    const { review } = await reviews.submitInvitedReview(token, goodReview);
    const photos = await prisma.reviewPhoto.findMany({ where: { invitationId: invitation.id } });
    expect(photos.filter((photo) => photo.reviewId === review.id)).toHaveLength(1);

    // The unconfirmed one is cleaned up later.
    expect(await reviews.purgeOrphanReviewPhotos(new Date(Date.now() + 2 * 86_400_000))).toBe(1);
    expect(h.destroyed).toContain(tickets[2]!.publicId);
  });
});

describe("moderation and public listing", () => {
  it("counts only approved reviews, sorts, filters by rating, paginates, and hides content", async () => {
    const { order } = await deliveredOrder();
    const product = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: order.id },
      select: { productId: true },
    });
    const productId = product.productId!;
    const ratings = [5, 4, 2, 5, 1, 3, 5];
    const ids: string[] = [];
    for (const [index, rating] of ratings.entries()) {
      const created = await prisma.customerReview.create({
        data: {
          productId,
          orderId: order.id,
          email: order.email,
          authorName: `Buyer ${index}`,
          rating,
          title: `Review ${index}`,
          body: "A verified review body that is long enough.",
          isVerifiedPurchase: true,
          createdAt: new Date(Date.now() - (ratings.length - index) * 60_000),
        },
      });
      ids.push(created.id);
    }
    expect((await reviews.getReviewSummary(productId)).count).toBe(0);

    const admin = await prisma.adminUser.create({
      data: { email: `mod-${Date.now()}@vv.test`, name: "Mod", passwordHash: "x" },
    });
    const changed = await reviews.moderateReviews({
      ids,
      action: "approve",
      adminUserId: admin.id,
    });
    expect(changed).toHaveLength(ratings.length);
    expect(await reviews.getReviewSummary(productId)).toEqual({
      count: 7,
      average: 3.6,
      distribution: [1, 1, 1, 1, 3],
    });

    const page1 = await reviews.listApprovedReviews(productId, { pageSize: 3 });
    expect(page1).toMatchObject({ total: 7, pageCount: 3 });
    expect(page1.items.map((review) => review.title)).toEqual(["Review 6", "Review 5", "Review 4"]);
    const lowest = await reviews.listApprovedReviews(productId, { sort: "lowest", pageSize: 2 });
    expect(lowest.items.map((review) => review.rating)).toEqual([1, 2]);
    const fives = await reviews.listApprovedReviews(productId, { rating: 5 });
    expect(fives.total).toBe(3);
    // The listing never exposes reviewer emails.
    expect(JSON.stringify(page1.items)).not.toContain(order.email);

    await reviews.moderateReviews({
      ids: [ids[0]!],
      action: "hide",
      note: "Personal details",
      adminUserId: admin.id,
    });
    expect((await reviews.getReviewSummary(productId)).count).toBe(6);
    await expect(
      reviews.moderateReviews({ ids: [ids[1]!], action: "reject", adminUserId: admin.id }),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    const restored = await reviews.moderateReviews({
      ids: [ids[0]!],
      action: "approve",
      adminUserId: admin.id,
    });
    expect(restored[0]).toMatchObject({ from: "HIDDEN", to: "APPROVED" });

    const admins = await reviews.listReviewsForAdmin({ page: 1, status: "APPROVED", rating: 5 });
    expect(admins.rows.every((row) => row.rating === 5 && row.status === "APPROVED")).toBe(true);
  });

  it("serves the public review list through a validated action", async () => {
    expect(await reviewActions.listProductReviewsAction({ productId: "bad id!" })).toBeNull();
    const product = await createProduct();
    expect(
      await reviewActions.listProductReviewsAction({
        productId: product.id,
        sort: "nonsense",
        page: "x",
      }),
    ).toMatchObject({ total: 0, page: 1 });
  });
});

describe("wishlist", () => {
  it("returns live product data and reports removed products", async () => {
    const kept = await createProduct({ basePrice: 3000, variants: [{ stock: 2 }, { stock: 0 }] });
    const archived = await createProduct();
    await prisma.product.update({ where: { id: archived.id }, data: { status: "ARCHIVED" } });
    const result = await getWishlistItems([kept.id, archived.id, "doesnotexist0000"]);
    expect(result.items.map((item) => item.id)).toEqual([kept.id]);
    expect(result.missing).toEqual([archived.id, "doesnotexist0000"]);
    expect(result.items[0]!.variants.map((variant) => variant.available)).toEqual([2, 0]);
  });
});

describe("newsletter consent", () => {
  it("records consent, confirms with double opt-in, and never duplicates", async () => {
    const email = `fan-${Date.now()}@example.com`;
    const first = await newsletter.subscribeToNewsletter(email, "homepage", {
      consentVersion: "newsletter-v1",
      ipHash: "hash",
    });
    expect(first.status).toBe("confirmation_required");
    const pending = await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { email } });
    expect(pending).toMatchObject({
      status: "PENDING",
      consentVersion: "newsletter-v1",
      ipHash: "hash",
    });
    if (first.status !== "confirmation_required") throw new Error("unexpected");
    await newsletter.confirmNewsletterSubscription(first.confirmToken);
    expect(
      await newsletter.subscribeToNewsletter(email.toUpperCase(), "footer", {
        consentVersion: "newsletter-v1",
      }),
    ).toEqual({
      status: "already_subscribed",
    });
    expect(await prisma.newsletterSubscriber.count({ where: { email } })).toBe(1);

    // After unsubscribing, an old confirmation link can't re-subscribe them.
    await newsletter.unsubscribeFromNewsletter(first.unsubscribeToken);
    expect(await newsletter.confirmNewsletterSubscription(first.confirmToken)).toBeNull();
  });

  it("subscribes straight away when double opt-in is off, and exports with consent records", async () => {
    const email = `single-${Date.now()}@example.com`;
    const result = await newsletter.subscribeToNewsletter(email, "footer", {
      doubleOptIn: false,
      consentVersion: "newsletter-v1",
    });
    expect(result.status).toBe("subscribed");
    const row = await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { email } });
    expect(row).toMatchObject({ status: "SUBSCRIBED", consentVersion: "newsletter-v1" });
    expect(row.confirmedAt).toBeInstanceOf(Date);

    const csv = await newsletter.subscriberCsvRows({ q: email });
    expect(csv[0]).toEqual([
      "email",
      "status",
      "source",
      "consent_at",
      "consent_version",
      "confirmed_at",
      "unsubscribed_at",
    ]);
    expect(csv[1]).toEqual(expect.arrayContaining([email, "SUBSCRIBED", "newsletter-v1"]));

    await newsletter.unsubscribeSubscriberById(row.id);
    const listed = await newsletter.listSubscribers({ q: email, page: 1, pageSize: 10 });
    expect(listed.rows[0]).toMatchObject({ status: "UNSUBSCRIBED" });
  });

  it("buying something never creates a subscription", async () => {
    const product = await createProduct();
    const email = `buyer-optin-${Date.now()}@example.com`;
    await placeOrder([{ variantId: product.variants[0]!.id, quantity: 1 }], { email });
    expect(await prisma.newsletterSubscriber.count({ where: { email } })).toBe(0);
  });
});
