// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  calculateTotals,
  computeDiscount,
  isLineDiscountable,
  type DiscountRule,
} from "@/lib/pricing";
import { safePreviewPath } from "@/lib/storefront/preview";
import {
  homepageDocumentSchema,
  hrefSchema,
  navigationDocumentSchema,
  pageContentSchema,
} from "@/lib/validations/cms";
import { homepageSectionSettingsSchemas } from "@/lib/validations/content";
import {
  campaignInputSchema,
  discountCodeInputSchema,
  EMPTY_DISCOUNT,
  emptyCampaign,
  promotionState,
} from "@/lib/validations/discounts";
import { settingSchemas } from "@/lib/validations/settings";

const rule = (overrides: Partial<DiscountRule> = {}): DiscountRule => ({
  code: "TEST",
  type: "PERCENTAGE",
  value: 10,
  currency: null,
  minimumSubtotal: null,
  ...overrides,
});

const issues = (result: {
  success: boolean;
  error?: { issues: Array<{ path: PropertyKey[]; message: string }> };
}) =>
  result.success
    ? []
    : (result.error?.issues ?? []).map((issue) => `${issue.path.join(".")}: ${issue.message}`);

describe("discount targeting and caps", () => {
  const targets = {
    appliesTo: "PRODUCTS" as const,
    productIds: ["p1"],
    collectionIds: [],
    excludeSaleItems: false,
  };

  it("matches lines by product, collection, and sale state", () => {
    expect(isLineDiscountable(undefined, { productId: "x" })).toBe(true);
    expect(isLineDiscountable(targets, { productId: "p1" })).toBe(true);
    expect(isLineDiscountable(targets, { productId: "p2" })).toBe(false);
    expect(
      isLineDiscountable(
        { ...targets, appliesTo: "COLLECTIONS", collectionIds: ["c1"] },
        { productId: "p9", collectionIds: ["c0", "c1"] },
      ),
    ).toBe(true);
    expect(
      isLineDiscountable({ ...targets, excludeSaleItems: true }, { productId: "p1", onSale: true }),
    ).toBe(false);
  });

  it("checks the minimum on the whole bag, reduces only eligible items, and applies the cap", () => {
    // 20% of 50.00 eligible = 10.00, capped at 7.50; minimum 80.00 met by the whole 100.00 bag.
    expect(
      computeDiscount(
        rule({ value: 20, maxAmount: 750, minimumSubtotal: 8000 }),
        10_000,
        "USD",
        5000,
      ),
    ).toEqual({ ok: true, amount: 750, freeShipping: false });
    expect(computeDiscount(rule(), 10_000, "USD", 0)).toEqual({
      ok: false,
      reason: "NOT_APPLICABLE",
    });
    expect(
      computeDiscount(
        rule({ type: "FIXED_AMOUNT", value: 5000, currency: "USD" }),
        9000,
        "USD",
        3000,
      ),
    ).toMatchObject({
      amount: 3000,
    });
  });

  it("allocates a product code only across matching lines", () => {
    const totals = calculateTotals({
      currency: "USD",
      lines: [
        { unitPrice: 4000, quantity: 1, productId: "p1" },
        { unitPrice: 6000, quantity: 1, productId: "p2", onSale: true },
      ],
      discount: rule({
        value: 50,
        targets: { ...targets, productIds: ["p1", "p2"], excludeSaleItems: true },
      }),
      shippingMethod: null,
      freeShippingThreshold: null,
      freeShippingMethodCode: "standard",
      tax: { enabled: false, rateBps: 0, applyToShipping: false },
    });
    expect(totals.discountTotal).toBe(2000);
    expect(totals.lineDiscounts).toEqual([2000, 0]);
    expect(totals.total).toBe(8000);
  });
});

describe("content blocks", () => {
  it("only allows safe links", () => {
    for (const ok of [
      "/shop",
      "/pages/faq#returns",
      "https://instagram.com/vv",
      "mailto:hi@vv.example",
    ]) {
      expect(hrefSchema.safeParse(ok).success).toBe(true);
    }
    for (const bad of ["javascript:alert(1)", "//evil.example", "data:text/html,x", "shop"]) {
      expect(hrefSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("validates homepage sections by type", () => {
    const base = { label: "Hero", isActive: true };
    const hero = (overrides: Record<string, unknown>) => ({
      ...base,
      type: "HERO",
      settings: {},
      ...overrides,
    });
    expect(issues(homepageDocumentSchema.safeParse({ sections: [hero({})] }))).toContain(
      "sections.0.heading: A hero needs a headline",
    );
    expect(
      issues(
        homepageDocumentSchema.safeParse({ sections: [hero({ heading: "Hi", ctaLabel: "Shop" })] }),
      ),
    ).toContain("sections.0.ctaHref: Add a link");
    expect(
      issues(
        homepageDocumentSchema.safeParse({
          sections: [{ ...base, type: "FEATURED_PRODUCTS", settings: { source: "manual" } }],
        }),
      ),
    ).toContain("sections.0.settings.productIds: Pick at least one product");
    const parsed = homepageDocumentSchema.parse({
      sections: [
        hero({
          heading: "Hi",
          subheading: "",
          startsAt: "",
          settings: { secondaryCta: { label: "", href: "" } },
        }),
      ],
    });
    // Empty inputs become null / undefined rather than empty strings.
    expect(parsed.sections[0]).toMatchObject({ subheading: null, startsAt: null });
    expect(parsed.sections[0]?.settings).not.toHaveProperty("secondaryCta.label");
  });

  it("gives newsletter copy and hand-picked products sensible defaults", () => {
    expect(homepageSectionSettingsSchemas.NEWSLETTER.parse({})).toMatchObject({
      buttonLabel: "Join",
      finePrint: expect.stringMatching(/Unsubscribe/),
    });
    expect(
      homepageSectionSettingsSchemas.COLLECTION_GRID.safeParse({ collectionIds: [] }).success,
    ).toBe(false);
  });

  it("limits navigation depth and page blocks", () => {
    expect(
      navigationDocumentSchema.safeParse({
        header: [
          {
            label: "Shop",
            href: "/shop",
            children: [{ label: "Tees", href: "/collections/t-shirts" }],
          },
        ],
        footerShop: [],
        footerHelp: [],
        footerCompany: [],
      }).success,
    ).toBe(true);
    expect(issues(pageContentSchema.safeParse({ title: "FAQ", blocks: [] }))).toContain(
      "blocks: Add at least one block",
    );
    expect(
      issues(pageContentSchema.safeParse({ title: "FAQ", blocks: [{ type: "faq", items: [] }] })),
    ).toContain("blocks.0.items: Add a question");
  });
});

describe("discount and sale input", () => {
  it("normalises codes and enforces type and scope rules", () => {
    expect(discountCodeInputSchema.parse({ ...EMPTY_DISCOUNT, code: "welcome10" }).code).toBe(
      "WELCOME10",
    );
    expect(issues(discountCodeInputSchema.safeParse({ ...EMPTY_DISCOUNT, code: "a b" }))).toEqual([
      expect.stringMatching(/^code:/),
    ]);
    expect(
      issues(
        discountCodeInputSchema.safeParse({
          ...EMPTY_DISCOUNT,
          code: "FIXED5",
          type: "FIXED_AMOUNT",
          amount: "",
          maxDiscountAmount: "10",
          appliesTo: "COLLECTIONS",
        }),
      ),
    ).toEqual([
      "amount: Enter the amount off",
      "maxDiscountAmount: A maximum only applies to percentage codes",
      "collectionIds: Choose at least one collection",
    ]);
    const data = discountCodeInputSchema.parse({
      ...EMPTY_DISCOUNT,
      code: "SAVE",
      minimumSubtotal: "80",
      maxDiscountAmount: "25.50",
      usageLimit: Number.NaN,
    });
    expect(data).toMatchObject({
      minimumSubtotal: 8000,
      maxDiscountAmount: 2550,
      usageLimit: null,
    });
  });

  it("reserves product-sale names and checks sale dates", () => {
    const now = new Date("2026-11-02T10:00:00.000Z");
    const base = { ...emptyCampaign(now), name: "Autumn", slug: "autumn", collectionIds: ["c1"] };
    expect(campaignInputSchema.safeParse(base).success).toBe(true);
    expect(issues(campaignInputSchema.safeParse({ ...base, slug: "product-sale-x" }))).toEqual([
      "slug: That prefix is reserved for product sales",
    ]);
    expect(issues(campaignInputSchema.safeParse({ ...base, percent: 95 }))).toEqual([
      "percent: 1–90%",
    ]);
    expect(
      issues(campaignInputSchema.safeParse({ ...base, endsAt: "2026-11-01T00:00:00.000Z" })),
    ).toEqual(["endsAt: End must be after the start"]);
  });

  it("derives a promotion's state", () => {
    const now = new Date("2026-11-02T00:00:00Z");
    const window = { startsAt: null, endsAt: null };
    expect(promotionState({ ...window, isActive: false }, now)).toBe("disabled");
    expect(promotionState({ ...window, isActive: true, usageLimit: 5, usageCount: 5 }, now)).toBe(
      "used-up",
    );
    expect(
      promotionState({ isActive: true, startsAt: new Date("2026-12-01"), endsAt: null }, now),
    ).toBe("scheduled");
    expect(
      promotionState({ isActive: true, startsAt: null, endsAt: new Date("2026-11-01") }, now),
    ).toBe("expired");
  });
});

describe("settings", () => {
  it("keeps social links to http(s), one per platform", () => {
    const store = { name: "VVRUE", supportEmail: "hi@example.com" };
    expect(
      settingSchemas.store.safeParse({
        ...store,
        socialLinks: [{ platform: "x", url: "javascript:alert(1)" }],
      }).success,
    ).toBe(false);
    expect(
      issues(
        settingSchemas.store.safeParse({
          ...store,
          socialLinks: [
            { platform: "x", url: "https://x.com/a" },
            { platform: "x", url: "https://x.com/b" },
          ],
        }),
      ),
    ).toEqual(["socialLinks: Each platform can be listed once"]);
    expect(
      settingSchemas.store.parse({ ...store, notificationEmail: "" }).notificationEmail,
    ).toBeNull();
  });

  it("needs %s in the title template and normalises tax regions and countries", () => {
    expect(issues(settingSchemas.seo.safeParse({ titleTemplate: "VVRUE" }))).toEqual([
      "titleTemplate: Include %s where the page title goes",
    ]);
    const tax = settingSchemas.tax.parse({
      enabled: true,
      rateBps: 800,
      label: "Tax",
      applyToShipping: false,
      rates: [{ country: "us", region: "", rateBps: 0 }],
    });
    expect(tax.rates[0]).toEqual({ country: "US", rateBps: 0 });
  });
});

describe("preview paths", () => {
  it("only opens storefront pages", () => {
    expect(safePreviewPath("/pages/about")).toBe("/pages/about");
    expect(safePreviewPath("/?x=1#top")).toBe("/?x=1");
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/admin/settings",
      "/api/admin/x",
      "\\evil",
      null,
    ]) {
      expect(safePreviewPath(bad)).toBe("/");
    }
  });
});
