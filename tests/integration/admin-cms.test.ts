import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as AuthConfigModule from "@/lib/auth/config";
import type { AdminAuthConfig } from "@/lib/auth/config";
import type * as NextServerModule from "next/server";

/** Content, promotions, and settings management against the real database. */
const h = vi.hoisted(() => ({
  auth: null as AdminAuthConfig | null,
  cookies: new Map<string, string>(),
}));
vi.mock("@/lib/auth/config", async (importOriginal) => ({
  ...(await importOriginal<typeof AuthConfigModule>()),
  getAdminAuthConfig: () => h.auth,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookies.has(name) ? { name, value: h.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void h.cookies.set(name, value),
    delete: (name: string) => void h.cookies.delete(name),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.78", "user-agent": "vitest" }),
  draftMode: async () => ({ isEnabled: false, enable: () => {}, disable: () => {} }),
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

const { credentialFingerprint } = await import("@/lib/auth/config");
const { ADMIN_COOKIE_NAME, sealSessionToken } = await import("@/lib/auth/session-cookie");
const { createAdminSession } = await import("@/lib/services/admin-sessions");
const { prisma } = await import("@/lib/db/prisma");
const cms = await import("@/lib/services/cms");
const pages = await import("@/lib/services/admin-pages");
const promotions = await import("@/lib/services/admin-promotions");
const settings = await import("@/lib/services/admin-settings");
const { saveProduct, getProductForEditor } = await import("@/lib/services/admin-products");
const { buildQuote } = await import("@/lib/services/checkout");
const { applyCartDiscount } = await import("@/lib/services/cart");
const { getLiveVariant } = await import("@/lib/services/catalog");
const { markOrderPaid, recordPaymentAttempt } = await import("@/lib/services/orders");
const { productInputSchema } = await import("@/lib/validations/product");
const { discountCodeInputSchema, campaignInputSchema, EMPTY_DISCOUNT, emptyCampaign } =
  await import("@/lib/validations/discounts");
const contentActions = await import("@/lib/actions/admin-content");
const pageActions = await import("@/lib/actions/admin-pages");
const discountActions = await import("@/lib/actions/admin-discounts");
const settingsActions = await import("@/lib/actions/admin-settings");
const previewRoute = await import("@/app/api/admin/preview/route");
const { cartWith, createProduct, placeOrder } = await import("./factories");

let adminId = "";

beforeEach(async () => {
  h.cookies.clear();
  h.auth = null;
  adminId = (
    await prisma.adminUser.create({
      data: { email: `cms-${Date.now()}@vv.test`, name: "Editor", passwordHash: "x" },
    })
  ).id;
});

async function signIn(role: "OWNER" | "STAFF") {
  h.auth = {
    email: "owner@vv.test",
    passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
    secret: "integration-cms-secret-0123456789abcdefgh",
    sessionVersion: "1",
  };
  const admin = await prisma.adminUser.create({
    data: {
      email: `${role.toLowerCase()}-${Date.now()}@vv.test`,
      name: role,
      passwordHash: "x",
      role,
    },
  });
  const { token } = await createAdminSession(admin.id, {
    fingerprint: credentialFingerprint(h.auth),
  });
  h.cookies.set(ADMIN_COOKIE_NAME, await sealSessionToken(token, h.auth.secret));
  return admin;
}

async function paidOrder(variantId: string, email: string) {
  const order = await placeOrder([{ variantId, quantity: 1 }], { email });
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

const hero = (heading: string) => ({
  type: "HERO" as const,
  label: "Hero",
  isActive: true,
  heading,
  settings: { align: "left", theme: "dark", overlay: 35 },
});

describe("content documents", () => {
  it("drafts don't touch the live homepage until published, and publishing keeps history", async () => {
    const live = await prisma.homepageSection.create({
      data: { type: "MARQUEE", label: "Words", settings: { items: ["VVRUE"] }, position: 0 },
    });
    const initial = await cms.getDocumentState("homepage");
    expect(initial).toMatchObject({ hasDraft: false, version: 0 });
    expect(initial.value.sections.map((section) => section.id)).toEqual([live.id]);

    // Draft: add a hero first, hide the marquee.
    const draft = {
      sections: [hero("Worn different."), { ...initial.value.sections[0], isActive: false }],
    };
    const saved = await cms.saveDocumentDraft("homepage", draft, {
      adminUserId: adminId,
      baseDraftUpdatedAt: null,
    });
    expect(saved.hasDraft).toBe(true);
    expect(await prisma.homepageSection.count()).toBe(1);
    expect(await cms.getDraftValue("homepage")).toMatchObject({
      sections: [{ heading: "Worn different." }, {}],
    });

    // A second editor working from an old copy is stopped.
    await expect(
      cms.saveDocumentDraft("homepage", draft, { adminUserId: adminId, baseDraftUpdatedAt: null }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      cms.publishDocument("homepage", {
        adminUserId: adminId,
        draftUpdatedAt: "2020-01-01T00:00:00.000Z",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const published = await cms.publishDocument("homepage", {
      adminUserId: adminId,
      draftUpdatedAt: saved.draftUpdatedAt!,
    });
    expect(published.version).toBe(2); // 1 = the original, 2 = this publish
    const rows = await prisma.homepageSection.findMany({ orderBy: { position: "asc" } });
    expect(rows.map((row) => [row.type, row.position, row.isActive])).toEqual([
      ["HERO", 0, true],
      ["MARQUEE", 1, false],
    ]);
    expect(rows[1]?.id).toBe(live.id);
    expect(await cms.getDraftValue("homepage")).toBeNull();

    // Restore the original into the draft, then publish it back.
    const restored = await cms.restoreRevision("homepage", 1, { adminUserId: adminId });
    expect(restored.value.sections).toHaveLength(1);
    await cms.publishDocument("homepage", {
      adminUserId: adminId,
      draftUpdatedAt: restored.draftUpdatedAt,
    });
    expect((await prisma.homepageSection.findMany()).map((row) => [row.id, row.isActive])).toEqual([
      [live.id, true],
    ]);
    expect((await cms.listRevisions("homepage")).map((row) => row.version)).toEqual([3, 2, 1]);
  });

  it("saving the live value clears the draft, and references are checked", async () => {
    const state = await cms.getDocumentState("homepage");
    expect(
      await cms.saveDocumentDraft("homepage", state.published, {
        adminUserId: adminId,
        baseDraftUpdatedAt: null,
      }),
    ).toEqual({ hasDraft: false, draftUpdatedAt: null });

    const archived = await prisma.mediaAsset.create({
      data: {
        provider: "LOCAL",
        storageKey: "/demo/old.webp",
        url: "/demo/old.webp",
        status: "ARCHIVED",
      },
    });
    await expect(
      cms.saveDocumentDraft(
        "homepage",
        { sections: [{ ...hero("Hi"), mediaAssetId: archived.id }] },
        { adminUserId: adminId, baseDraftUpdatedAt: null },
      ),
    ).rejects.toMatchObject({
      code: "VALIDATION",
      details: { fieldErrors: { "sections.0.mediaAssetId": "That file is archived" } },
    });
  });

  it("publishes navigation, announcements, and footer copy", async () => {
    await prisma.navigationItem.create({
      data: {
        menu: "FOOTER_SOCIAL",
        label: "Instagram",
        href: "https://instagram.com",
        position: 0,
      },
    });
    const campaign = await prisma.promotionCampaign.create({
      data: { name: "Sale", slug: "sale", type: "PERCENTAGE", value: 10, startsAt: new Date() },
    });
    const banner = await prisma.banner.create({
      data: { placement: "ANNOUNCEMENT_BAR", message: "Old", campaignId: campaign.id },
    });

    const nav = await cms.saveDocumentDraft(
      "navigation",
      {
        header: [
          {
            label: "Shop",
            href: "/shop",
            children: [{ label: "Tees", href: "/collections/t-shirts" }],
          },
        ],
        footerShop: [{ label: "New", href: "/new-arrivals" }],
        footerHelp: [],
        footerCompany: [],
      },
      { adminUserId: adminId, baseDraftUpdatedAt: null },
    );
    await cms.publishDocument("navigation", {
      adminUserId: adminId,
      draftUpdatedAt: nav.draftUpdatedAt!,
    });
    const items = await prisma.navigationItem.findMany({
      orderBy: [{ menu: "asc" }, { position: "asc" }],
    });
    expect(items.map((item) => [item.menu, item.label, Boolean(item.parentId)])).toEqual([
      ["HEADER", "Shop", false],
      ["HEADER", "Tees", true],
      ["FOOTER_SHOP", "New", false],
      ["FOOTER_SOCIAL", "Instagram", false], // not managed here, left alone
    ]);

    const announcements = await cms.saveDocumentDraft(
      "announcements",
      {
        items: [
          { message: "Free shipping", isActive: true },
          {
            id: banner.id,
            message: "Sale on now",
            linkLabel: "Shop",
            linkHref: "/sale",
            isActive: true,
          },
        ],
      },
      { adminUserId: adminId, baseDraftUpdatedAt: null },
    );
    await cms.publishDocument("announcements", {
      adminUserId: adminId,
      draftUpdatedAt: announcements.draftUpdatedAt!,
    });
    const banners = await prisma.banner.findMany({ orderBy: { priority: "desc" } });
    expect(banners.map((row) => [row.message, row.priority])).toEqual([
      ["Free shipping", 2],
      ["Sale on now", 1],
    ]);
    expect(banners[1]).toMatchObject({ id: banner.id, campaignId: campaign.id });

    const footer = await cms.saveDocumentDraft(
      "footer",
      { tagline: "Made to fade.", bottomLine: "", showPaymentMethods: false },
      { adminUserId: adminId, baseDraftUpdatedAt: null },
    );
    expect(await cms.getPublishedFooter(prisma)).toMatchObject({
      tagline: "Worn in. Built to outlast.",
    });
    await cms.publishDocument("footer", {
      adminUserId: adminId,
      draftUpdatedAt: footer.draftUpdatedAt!,
    });
    expect(await cms.getPublishedFooter(prisma)).toEqual({
      tagline: "Made to fade.",
      bottomLine: "",
      showPaymentMethods: false,
    });
  });
});

describe("content pages", () => {
  it("keeps edits in a draft until published, and protects standard pages", async () => {
    const faq = await pages.createContentPage({ title: "FAQs", slug: "faq" });
    expect(await prisma.contentPage.findUniqueOrThrow({ where: { id: faq.id } })).toMatchObject({
      status: "DRAFT",
      blocks: [{ type: "faq" }],
    });
    const first = await pages.publishContentPage(faq.id, { draftUpdatedAt: null });
    expect(first.wasDraft).toBe(true);

    const editor = await pages.getPageForEditor(faq.id);
    const draft = await pages.savePageDraft(
      faq.id,
      { ...editor!.values, title: "Questions", blocks: [{ type: "markdown", body: "New copy" }] },
      { baseDraftUpdatedAt: null },
    );
    expect((await prisma.contentPage.findUniqueOrThrow({ where: { id: faq.id } })).title).toBe(
      "FAQs",
    );
    await expect(
      pages.savePageDraft(faq.id, editor!.values, { baseDraftUpdatedAt: null }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await pages.publishContentPage(faq.id, { draftUpdatedAt: draft.draftUpdatedAt });
    expect(await prisma.contentPage.findUniqueOrThrow({ where: { id: faq.id } })).toMatchObject({
      title: "Questions",
      blocks: [{ type: "markdown", body: "New copy" }],
      draft: null,
    });

    await expect(pages.deleteContentPage(faq.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await pages.unpublishContentPage(faq.id);
    const custom = await pages.createContentPage({ title: "Lookbook", slug: "lookbook" });
    await expect(
      pages.createContentPage({ title: "Again", slug: "lookbook" }),
    ).rejects.toMatchObject({
      details: { field: "slug" },
    });
    await pages.deleteContentPage(custom.id);
    expect((await pages.listContentPages()).missing.map((page) => page.slug)).toContain("about");
  });
});

describe("discount codes", () => {
  async function code(overrides: Partial<typeof EMPTY_DISCOUNT>) {
    const data = discountCodeInputSchema.parse({ ...EMPTY_DISCOUNT, ...overrides });
    return promotions.saveDiscountCode({ id: null, data, currency: "USD" });
  }

  it("targets products and collections, caps, and skips sale items when asked", async () => {
    const tee = await createProduct({ basePrice: 4000 });
    const hoodie = await createProduct({ basePrice: 8000, compareAtPrice: 10_000 });
    const drop = await prisma.collection.create({ data: { name: "Drop", slug: "drop" } });
    await prisma.productCollection.create({
      data: { productId: hoodie.id, collectionId: drop.id },
    });
    const lines = [
      { variantId: tee.variants[0]!.id, quantity: 1 },
      { variantId: hoodie.variants[0]!.id, quantity: 1 },
    ];
    const quote = (discountCode: string) => buildQuote({ lines, currency: "USD", discountCode });

    await code({ code: "TEE50", percent: 50, appliesTo: "PRODUCTS", productIds: [tee.id] });
    const teeQuote = await quote("TEE50");
    expect(teeQuote.lines.map((line) => line.lineDiscount)).toEqual([2000, 0]);

    await code({
      code: "DROP25",
      percent: 25,
      appliesTo: "COLLECTIONS",
      collectionIds: [drop.id],
      maxDiscountAmount: "15",
    });
    expect((await quote("DROP25")).discount).toMatchObject({ status: "applied", amount: 1500 });

    // The hoodie is reduced (compare-at), so an "exclude sale items" collection code has nothing to apply to.
    await code({
      code: "DROPFULL",
      percent: 10,
      appliesTo: "COLLECTIONS",
      collectionIds: [drop.id],
      excludeSaleItems: true,
    });
    expect((await quote("DROPFULL")).discount).toMatchObject({
      status: "rejected",
      reason: "NOT_APPLICABLE",
    });
    const cart = await cartWith([lines[1]!]);
    await expect(applyCartDiscount(cart.token, "dropfull")).rejects.toMatchObject({
      code: "INVALID_DISCOUNT",
      message: "That code doesn't apply to anything in your bag.",
    });
  });

  it("verifies first-order codes against the checkout email", async () => {
    const product = await createProduct({ variants: [{ stock: 10 }] });
    const variantId = product.variants[0]!.id;
    await code({ code: "FIRST15", percent: 15, firstOrderOnly: true });

    const anonymous = await buildQuote({
      lines: [{ variantId, quantity: 1 }],
      currency: "USD",
      discountCode: "FIRST15",
    });
    expect(anonymous.discount).toMatchObject({ status: "applied", firstOrderPending: true });

    await paidOrder(variantId, "Repeat@Example.com");
    await expect(
      placeOrder([{ variantId, quantity: 1 }], {
        email: "repeat@example.com",
        discountCode: "FIRST15",
      }),
    ).rejects.toMatchObject({ code: "INVALID_DISCOUNT", details: { reason: "FIRST_ORDER_ONLY" } });

    const first = await placeOrder([{ variantId, quantity: 1 }], {
      email: "new@example.com",
      discountCode: "FIRST15",
    });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({
      discountCode: "FIRST15",
    });
  });

  it("keeps used codes and validates limits against usage", async () => {
    const product = await createProduct({ variants: [{ stock: 10 }] });
    const saved = await code({ code: "ONCE", percent: 10 });
    await placeOrder([{ variantId: product.variants[0]!.id, quantity: 1 }], {
      discountCode: "ONCE",
    });
    await expect(promotions.deleteDiscountCode(saved.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const editor = await promotions.getDiscountForEditor(saved.id);
    await expect(
      promotions.saveDiscountCode({
        id: saved.id,
        data: discountCodeInputSchema.parse({ ...editor!.values, usageLimit: 1, code: "ONCE" }),
        currency: "USD",
      }),
    ).resolves.toMatchObject({ code: "ONCE" });
    await expect(code({ code: "once" })).rejects.toMatchObject({ details: { field: "code" } });
  });
});

describe("automatic sales", () => {
  it("collection sales follow products in and out of the collection", async () => {
    const category = await prisma.productCategory.create({
      data: { name: "Tees", slug: "tees-sale" },
    });
    const drop = await prisma.collection.create({ data: { name: "Drop", slug: "drop-sale" } });
    const inDrop = await createProduct({ basePrice: 5000 });
    await prisma.productCollection.create({
      data: { productId: inDrop.id, collectionId: drop.id },
    });
    const outside = await createProduct({ basePrice: 5000 });

    const sale = await promotions.saveCampaign({
      id: null,
      data: campaignInputSchema.parse({
        ...emptyCampaign(new Date(Date.now() - 60_000)),
        name: "Drop sale",
        slug: "drop-sale",
        percent: 20,
        appliesTo: "COLLECTIONS",
        collectionIds: [drop.id],
      }),
    });
    expect(sale.productCount).toBe(1);
    const price = async (productId: string) => {
      const live = await getLiveVariant({ productId, color: "Black", size: "S" });
      return live.status === "unavailable" ? null : live.price;
    };
    expect(await price(inDrop.id)).toBe(4000);
    expect(await price(outside.id)).toBe(5000);

    // Adding the other product to the collection in the editor puts it on sale…
    const editor = await getProductForEditor(outside.id);
    const values = { ...editor!.values, categoryId: category.id, collectionIds: [drop.id] };
    await saveProduct({
      id: outside.id,
      data: productInputSchema.parse(values),
      adminUserId: adminId,
    });
    expect(await price(outside.id)).toBe(4000);
    // …and taking it out ends it.
    await saveProduct({
      id: outside.id,
      data: productInputSchema.parse({ ...values, collectionIds: [] }),
      adminUserId: adminId,
    });
    expect(await price(outside.id)).toBe(5000);

    // Product-editor sales are managed there only.
    const productSale = await prisma.promotionCampaign.create({
      data: {
        name: "x",
        slug: `product-sale-${inDrop.id}`,
        type: "FIXED_AMOUNT",
        value: 100,
        startsAt: new Date(),
      },
    });
    await expect(promotions.setCampaignActive(productSale.id, false)).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });
});

describe("settings", () => {
  it("validates shipping, guards the currency, and applies review rules", async () => {
    const current = (await settings.getSettingsForAdmin()).values.shipping;
    await expect(
      settings.saveSettingsSection(
        "shipping",
        { ...current, freeShippingMethodCode: "nope" },
        adminId,
      ),
    ).rejects.toMatchObject({ details: { field: "freeShippingMethodCode" } });
    await expect(
      settings.saveSettingsSection("shipping", { ...current, currency: "EUR" }, adminId),
    ).rejects.toMatchObject({ details: { field: "currency" } });
    expect(
      (
        await settings.saveSettingsSection(
          "shipping",
          { ...current, freeShippingThreshold: 9900 },
          adminId,
        )
      ).changed,
    ).toEqual(["freeShippingThreshold"]);

    const product = await createProduct({ variants: [{ stock: 5 }] });
    await placeOrder([{ variantId: product.variants[0]!.id, quantity: 1 }]); // unpaid checkout
    await expect(settings.changeStoreCurrency("EUR", adminId)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await prisma.order.updateMany({ data: { status: "CANCELLED" } });
    expect(await settings.changeStoreCurrency("EUR", adminId)).toMatchObject({
      from: "USD",
      to: "EUR",
    });
    expect(await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).toMatchObject({
      currency: "EUR",
      basePrice: 5000,
    });
  });

  it("reports payment keys without exposing them", () => {
    const status = settings.paymentKeyStatus();
    expect(Object.keys(status)).toEqual(["STRIPE", "PAYPAL"]);
    expect(JSON.stringify(status)).not.toMatch(/sk_|whsec_/);
  });
});

describe("authorization and audit", () => {
  it("refuses everything without a session", async () => {
    for (const result of [
      await contentActions.saveContentDraftAction({ key: "footer", value: {}, base: null }),
      await contentActions.publishContentAction({
        key: "footer",
        draftUpdatedAt: new Date().toISOString(),
      }),
      await pageActions.createPageAction({ title: "X", slug: "x" }),
      await discountActions.saveDiscountCodeAction({ id: null, data: EMPTY_DISCOUNT }),
      await discountActions.searchPickerProductsAction({ q: "" }),
      await settingsActions.saveSettingsAction({ key: "reviews", value: {} }),
      await settingsActions.changeCurrencyAction({ currency: "EUR", confirm: true }),
    ]) {
      expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
    }
    expect(
      (await previewRoute.GET(new Request("http://localhost/api/admin/preview?path=/"))).status,
    ).toBe(401);
  });

  it("lets staff edit content but not settings or discounts, and audits publishes", async () => {
    await signIn("STAFF");
    expect(await settingsActions.saveSettingsAction({ key: "reviews", value: {} })).toMatchObject({
      code: "FORBIDDEN",
    });
    expect(
      await discountActions.saveDiscountCodeAction({
        id: null,
        data: { ...EMPTY_DISCOUNT, code: "STAFF" },
      }),
    ).toMatchObject({ code: "FORBIDDEN" });

    const saved = await contentActions.saveContentDraftAction({
      key: "footer",
      value: { tagline: "By staff", bottomLine: "", showPaymentMethods: true },
      base: null,
    });
    expect(saved).toMatchObject({ ok: true, data: { hasDraft: true } });
    const invalid = await contentActions.saveContentDraftAction({
      key: "footer",
      value: { tagline: "" },
      base: null,
    });
    expect(invalid).toMatchObject({
      ok: false,
      code: "VALIDATION",
      fieldErrors: { "value.tagline": "Enter a tagline" },
    });

    if (!saved.ok) throw new Error("unreachable");
    expect(
      await contentActions.publishContentAction({
        key: "footer",
        draftUpdatedAt: saved.data.draftUpdatedAt!,
      }),
    ).toMatchObject({ ok: true });
    const response = await previewRoute.GET(
      new Request("http://localhost/api/admin/preview?path=//evil.example"),
    );
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/");
    const actions = (await prisma.adminAuditLog.findMany({ orderBy: { createdAt: "asc" } })).map(
      (row) => row.action,
    );
    expect(actions).toEqual(["content.publish"]);
  });
});
