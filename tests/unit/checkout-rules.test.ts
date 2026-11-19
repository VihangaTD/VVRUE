import { describe, expect, it } from "vitest";

import { isShippableCountry, shippingMethodsFor, taxRateFor } from "@/lib/checkout/rules";
import { addressFormatFor } from "@/lib/checkout/regions";
import {
  addressSchema,
  checkoutDetailsSchema,
  phoneSchema,
  startCheckoutSchema,
} from "@/lib/validations/checkout";
import { settingSchemas, type SettingValue } from "@/lib/validations/settings";

const shipping: SettingValue<"shipping"> = {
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
      countries: ["CA", "GB"],
    },
  ],
  freeShippingThreshold: 15_000,
  freeShippingMethodCode: "standard",
  allowedCountries: ["US", "CA", "GB", "AU"],
};

const tax: SettingValue<"tax"> = {
  enabled: true,
  rateBps: 800,
  label: "Tax",
  applyToShipping: false,
  rates: [
    { country: "US", region: "NY", rateBps: 888 },
    { country: "CA", rateBps: 500 },
  ],
};

const address = {
  firstName: "Ada",
  lastName: "Lovelace",
  line1: "1 Analytical Way",
  city: "New York",
  region: "NY",
  postalCode: "10001",
  country: "us",
};

describe("shipping rules", () => {
  it("offers only the methods that serve the destination", () => {
    expect(shippingMethodsFor(shipping.methods, { country: "US" }).map((m) => m.code)).toEqual([
      "standard",
      "express",
    ]);
    expect(shippingMethodsFor(shipping.methods, { country: "gb" }).map((m) => m.code)).toEqual([
      "intl",
    ]);
    expect(shippingMethodsFor(shipping.methods, null)).toHaveLength(3);
  });

  it("treats a country as shippable only when it is allowed and a method serves it", () => {
    expect(isShippableCountry(shipping, "CA")).toBe(true);
    expect(isShippableCountry(shipping, "AU")).toBe(false); // allowed, but no method
    expect(isShippableCountry(shipping, "FR")).toBe(false);
  });

  it("keeps older settings without per-method countries valid", () => {
    const legacy = settingSchemas.shipping.parse({
      ...shipping,
      methods: [{ code: "standard", name: "Standard", price: 800, minDays: 3, maxDays: 7 }],
    });
    expect(shippingMethodsFor(legacy.methods, { country: "AU" })).toHaveLength(1);
    expect(
      settingSchemas.tax.parse({
        enabled: true,
        rateBps: 800,
        label: "Tax",
        applyToShipping: false,
      }).rates,
    ).toEqual([]);
  });
});

describe("tax rules", () => {
  it("prefers a region rule, then a country rule, then the default rate", () => {
    expect(taxRateFor(tax, { country: "US", region: "ny" })).toBe(888);
    expect(taxRateFor(tax, { country: "US", region: "CA" })).toBe(800);
    expect(taxRateFor(tax, { country: "CA", region: "ON" })).toBe(500);
    expect(taxRateFor(tax, { country: "GB" })).toBe(800);
    expect(taxRateFor(tax, null)).toBe(800);
  });

  it("is zero when tax is disabled", () => {
    expect(taxRateFor({ ...tax, enabled: false }, { country: "US", region: "NY" })).toBe(0);
  });
});

describe("checkout validation", () => {
  it("normalises and validates addresses per country", () => {
    expect(addressSchema.parse(address).country).toBe("US");
    expect(addressSchema.safeParse({ ...address, region: "" }).success).toBe(false);
    expect(addressSchema.safeParse({ ...address, postalCode: "ABC" }).success).toBe(false);
    expect(
      addressSchema.safeParse({ ...address, country: "CA", region: "ON", postalCode: "m5v 2t6" })
        .success,
    ).toBe(true);
    expect(
      addressSchema.safeParse({ ...address, country: "GB", region: "", postalCode: "SW1A 1AA" })
        .success,
    ).toBe(true);
    expect(addressFormatFor("US").regions).toHaveLength(51);
    expect(addressFormatFor("FR").regions).toBeNull();
  });

  it("accepts real phone numbers only", () => {
    expect(phoneSchema.safeParse("+1 (212) 555-0100").success).toBe(true);
    expect(phoneSchema.safeParse("12345").success).toBe(false);
    expect(phoneSchema.safeParse("call me").success).toBe(false);
  });

  const details = {
    email: " Shopper@Example.com ",
    phone: "+1 212 555 0100",
    acceptsMarketing: false,
    shippingAddress: address,
    billingSameAsShipping: true,
    shippingMethodCode: "standard",
    paymentProvider: "STRIPE",
  };

  it("requires a billing address only when it differs from delivery", () => {
    expect(checkoutDetailsSchema.parse(details).email).toBe("shopper@example.com");
    const separate = checkoutDetailsSchema.safeParse({ ...details, billingSameAsShipping: false });
    expect(separate.success).toBe(false);
    expect(separate.error?.issues[0]?.path).toEqual(["billingAddress"]);
  });

  it("rejects unknown payment providers", () => {
    expect(
      checkoutDetailsSchema.safeParse({ ...details, paymentProvider: "BITCOIN" }).success,
    ).toBe(false);
  });

  it("drops any prices or totals a browser tries to send", () => {
    const parsed = startCheckoutSchema.parse({
      attemptId: "4f8e2a8c-1d2b-4c3e-9f00-112233445566",
      details: { ...details, total: 1, subtotal: 1, discountTotal: 99_999 },
      total: 1,
    });
    expect(parsed).not.toHaveProperty("total");
    expect(parsed.details).not.toHaveProperty("total");
    expect(parsed.details).not.toHaveProperty("discountTotal");
  });

  it("requires a well-formed attempt id", () => {
    expect(startCheckoutSchema.safeParse({ attemptId: "short", details }).success).toBe(false);
  });
});
