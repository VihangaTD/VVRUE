import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/db/prisma";
import { hashToken } from "@/lib/security/tokens";
import {
  createAdminSession,
  revokeAdminSession,
  validateAdminSession,
} from "@/lib/services/admin-sessions";
import { logAdminAction } from "@/lib/services/audit";
import {
  getPublishedProductBySlug,
  listPublishedProducts,
  setProductStatus,
} from "@/lib/services/catalog";
import { getHomepageSections, getNavigation } from "@/lib/services/content";
import { claimEmailSend, markEmailFailed, markEmailSent } from "@/lib/services/email-events";
import {
  confirmNewsletterSubscription,
  subscribeToNewsletter,
  unsubscribeFromNewsletter,
} from "@/lib/services/newsletter";
import { getSetting, setSetting } from "@/lib/services/settings";
import {
  claimWebhookEvent,
  completeWebhookEvent,
  failWebhookEvent,
  STALE_WEBHOOK_CLAIM_MS,
} from "@/lib/services/webhooks";

import { createProduct, placeOrder } from "./factories";

describe("catalog visibility", () => {
  it("lists only published, active products and archives instead of deleting", async () => {
    const live = await createProduct({ basePrice: 4000, compareAtPrice: 5000 });
    await createProduct({ status: "DRAFT" });
    const archived = await createProduct();
    await setProductStatus(archived.id, "ARCHIVED");

    const page = await listPublishedProducts();
    expect(page.items.map((item) => item.id)).toEqual([live.id]);
    expect(page.items[0]).toMatchObject({
      priceMin: 4000,
      compareAtPrice: 5000,
      isOnSale: true,
      isSoldOut: false,
    });

    expect(await getPublishedProductBySlug(archived.slug)).toBeNull();
    const row = await prisma.product.findUniqueOrThrow({ where: { id: archived.id } });
    expect(row.archivedAt).not.toBeNull();
  });

  it("prevents hard-deleting variants that have stock history", async () => {
    const product = await createProduct({ variants: [{ stock: 3 }] });
    await expect(
      prisma.productVariant.delete({ where: { id: product.variants[0]?.id ?? "" } }),
    ).rejects.toThrow();
  });
});

describe("database constraints", () => {
  it("rejects negative stock and inconsistent order totals at the database level", async () => {
    const product = await createProduct({ variants: [{ stock: 1 }] });
    await expect(
      prisma.productVariant.update({
        where: { id: product.variants[0]?.id ?? "" },
        data: { stock: -1 },
      }),
    ).rejects.toThrow();

    const order = await placeOrder([{ variantId: product.variants[0]?.id ?? "", quantity: 1 }]);
    await expect(
      prisma.order.update({ where: { id: order.id }, data: { total: 1 } }),
    ).rejects.toThrow();
  });

  it("requires upper-case discount codes and valid percentages", async () => {
    await expect(
      prisma.discount.create({ data: { code: "lower", type: "PERCENTAGE", value: 10 } }),
    ).rejects.toThrow();
    await expect(
      prisma.discount.create({ data: { code: "TOOBIG", type: "PERCENTAGE", value: 150 } }),
    ).rejects.toThrow();
  });
});

describe("webhook idempotency", () => {
  it("claims an event once, skips redeliveries, and allows retry after failure", async () => {
    const event = {
      provider: "STRIPE" as const,
      eventId: "evt_1",
      eventType: "checkout.session.completed",
      payload: { id: "evt_1" },
    };

    const first = await claimWebhookEvent(event);
    expect(first.claimed).toBe(true);
    expect(await claimWebhookEvent(event)).toMatchObject({ claimed: false, reason: "in_progress" });

    if (!first.claimed) throw new Error("unreachable");
    await failWebhookEvent(first.id, new Error("boom"));
    const retry = await claimWebhookEvent(event);
    expect(retry).toMatchObject({ claimed: true, attempts: 2 });

    if (!retry.claimed) throw new Error("unreachable");
    await completeWebhookEvent(retry.id);
    expect(await claimWebhookEvent(event)).toMatchObject({ claimed: false, reason: "duplicate" });
    expect(await prisma.webhookEvent.count()).toBe(1);
  });

  it("handles concurrent deliveries of the same event", async () => {
    const event = {
      provider: "PAYPAL" as const,
      eventId: "WH-1",
      eventType: "PAYMENT.CAPTURE.COMPLETED",
      payload: {},
    };
    const results = await Promise.all([
      claimWebhookEvent(event),
      claimWebhookEvent(event),
      claimWebhookEvent(event),
    ]);
    expect(results.filter((result) => result.claimed)).toHaveLength(1);
  });

  it("lets a redelivery take over a claim left behind by a crashed run", async () => {
    const event = {
      provider: "STRIPE" as const,
      eventId: "evt_crashed",
      eventType: "checkout.session.completed",
      payload: {},
    };
    const first = await claimWebhookEvent(event);
    if (!first.claimed) throw new Error("unreachable");
    // Fresh claim: still running elsewhere.
    expect(await claimWebhookEvent(event)).toMatchObject({ claimed: false, reason: "in_progress" });

    // The function died without recording an outcome; the claim goes stale.
    await prisma.webhookEvent.update({
      where: { id: first.id },
      data: { lockedAt: new Date(Date.now() - STALE_WEBHOOK_CLAIM_MS - 1000) },
    });
    const takeover = await claimWebhookEvent(event);
    expect(takeover).toMatchObject({ claimed: true, attempts: 2 });
    if (!takeover.claimed) throw new Error("unreachable");
    await completeWebhookEvent(takeover.id);
    expect(await prisma.webhookEvent.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({
      status: "PROCESSED",
      lockedAt: null,
    });
  });
});

describe("email idempotency", () => {
  it("sends a logical email once, allowing a retry only after failure", async () => {
    const input = {
      idempotencyKey: "order-confirmation:o1",
      template: "order-confirmation",
      toEmail: "a@example.com",
      subject: "Thanks",
    };
    const first = await claimEmailSend(input);
    expect(first.shouldSend).toBe(true);
    expect((await claimEmailSend(input)).shouldSend).toBe(false);

    await markEmailFailed(first.id, new Error("smtp down"));
    const retry = await claimEmailSend(input);
    expect(retry.shouldSend).toBe(true);
    await markEmailSent(retry.id, "msg_123");
    expect(await claimEmailSend(input)).toMatchObject({ shouldSend: false, status: "SENT" });
  });
});

describe("admin sessions", () => {
  it("stores only a token hash and validates, slides, and revokes sessions", async () => {
    const admin = await prisma.adminUser.create({
      data: {
        email: "owner@example.com",
        name: "Owner",
        passwordHash: "not-a-real-hash",
        role: "OWNER",
      },
    });
    const { token } = await createAdminSession(admin.id, {
      fingerprint: "fp",
      ipAddress: "127.0.0.1",
    });

    const stored = await prisma.adminSession.findFirstOrThrow();
    expect(stored.tokenHash).toBe(hashToken(token));
    expect(stored.tokenHash).not.toContain(token);

    const session = await validateAdminSession(token, { fingerprint: "fp" });
    if (!session.ok) throw new Error("expected a valid session");
    expect(session.context.user).toEqual(
      expect.objectContaining({ email: "owner@example.com", role: "OWNER" }),
    );
    expect(session.context.user).not.toHaveProperty("passwordHash");

    expect(await validateAdminSession("forged-token", { fingerprint: "fp" })).toEqual({
      ok: false,
      reason: "missing",
    });
    await revokeAdminSession(token);
    expect(await validateAdminSession(token, { fingerprint: "fp" })).toEqual({
      ok: false,
      reason: "revoked",
    });
  });

  it("rejects expired sessions and deactivated admins", async () => {
    const admin = await prisma.adminUser.create({
      data: { email: "staff@example.com", name: "Staff", passwordHash: "x" },
    });
    const { token, session } = await createAdminSession(admin.id, { fingerprint: "fp" });
    await prisma.adminSession.update({
      where: { id: session.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await validateAdminSession(token, { fingerprint: "fp" })).toMatchObject({
      reason: "expired",
    });

    const fresh = await createAdminSession(admin.id, { fingerprint: "fp" });
    await prisma.adminUser.update({ where: { id: admin.id }, data: { isActive: false } });
    expect(await validateAdminSession(fresh.token, { fingerprint: "fp" })).toMatchObject({
      reason: "inactive",
    });
  });

  it("redacts secrets from audit logs", async () => {
    const entry = await logAdminAction({
      adminUserId: null,
      action: "settings.update",
      entityType: "SiteSetting",
      changes: { stripeSecretKey: "sk_live_x", nested: { passwordHash: "abc", name: "ok" } },
    });
    expect(entry.changes).toEqual({
      stripeSecretKey: "[redacted]",
      nested: { passwordHash: "[redacted]", name: "ok" },
    });
  });
});

describe("newsletter double opt-in", () => {
  it("subscribes, confirms with a hashed token, and unsubscribes", async () => {
    const result = await subscribeToNewsletter("  Fan@Example.com ", "footer", {
      consentVersion: "test-v1",
    });
    if (result.status !== "confirmation_required") throw new Error("expected confirmation");

    const stored = await prisma.newsletterSubscriber.findUniqueOrThrow({
      where: { email: "fan@example.com" },
    });
    expect(stored).toMatchObject({
      status: "PENDING",
      confirmTokenHash: hashToken(result.confirmToken),
    });

    expect(await confirmNewsletterSubscription("wrong")).toBeNull();
    expect((await confirmNewsletterSubscription(result.confirmToken))?.status).toBe("SUBSCRIBED");
    expect(
      await subscribeToNewsletter("fan@example.com", "footer", { consentVersion: "test-v1" }),
    ).toEqual({
      status: "already_subscribed",
    });
    expect((await unsubscribeFromNewsletter(result.unsubscribeToken))?.status).toBe("UNSUBSCRIBED");
  });
});

describe("settings and content", () => {
  it("validates settings on write and fails loudly on corrupt rows", async () => {
    expect((await getSetting("tax")).enabled).toBe(false);
    await expect(
      setSetting("tax", { enabled: true, rateBps: -5, label: "Tax", applyToShipping: false }),
    ).rejects.toThrow();
    await prisma.siteSetting.create({
      data: { key: "checkout", value: { reservationMinutes: "soon" } },
    });
    await expect(getSetting("checkout")).rejects.toThrow(/invalid/);
  });

  it("skips homepage sections with invalid settings and builds navigation trees", async () => {
    await prisma.homepageSection.createMany({
      data: [
        { type: "MARQUEE", label: "ok", settings: { items: ["a"], speedSeconds: 30 }, position: 0 },
        { type: "MARQUEE", label: "broken", settings: { items: [] }, position: 1 },
        {
          type: "HERO",
          label: "future",
          settings: {},
          startsAt: new Date(Date.now() + 86_400_000),
          position: 2,
        },
      ],
    });
    const sections = await getHomepageSections();
    expect(sections.map((section) => section.label)).toEqual(["ok"]);

    const parent = await prisma.navigationItem.create({
      data: { menu: "HEADER", label: "Shop", href: "/shop" },
    });
    await prisma.navigationItem.create({
      data: { menu: "HEADER", label: "Tees", href: "/shop/tees", parentId: parent.id },
    });
    const nav = await getNavigation("HEADER");
    expect(nav).toHaveLength(1);
    expect(nav[0]?.children.map((child) => child.label)).toEqual(["Tees"]);
  });
});
