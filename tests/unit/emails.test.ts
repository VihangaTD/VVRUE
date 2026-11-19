// @vitest-environment node
import { describe, expect, it } from "vitest";

import { EMAIL_TEMPLATES, renderEmail, renderPreview, type TemplateKey } from "@/lib/email/render";
import { isTransientResendError } from "@/lib/email/send";
import { SAMPLE_BRAND } from "@/lib/email/components";

describe("email templates", () => {
  it.each(Object.keys(EMAIL_TEMPLATES) as TemplateKey[])(
    "%s renders branded, accessible HTML and a text version",
    async (key) => {
      const email = await renderPreview(key);
      expect(email.subject.length).toBeGreaterThan(5);
      expect(email.html).toMatch(/^<!DOCTYPE html/i);
      expect(email.html).toContain('lang="en"');
      expect(email.html).toContain("#EDE5D6"); // VVRUE cream background
      expect(email.html).toContain(SAMPLE_BRAND.supportEmail);
      expect(email.html).not.toMatch(/<script/i);
      expect(email.text.length).toBeGreaterThan(40);
      expect(email.text).not.toMatch(/<[a-z]/i);
    },
  );

  it("escapes customer-supplied text", async () => {
    const email = await renderEmail("contact-notification", {
      brand: SAMPLE_BRAND,
      name: "Sam <script>alert(1)</script>",
      email: "sam@example.com",
      topic: "Sizing & fit",
      orderNumber: null,
      message: 'Hi <img src=x onerror="alert(1)">',
      receivedAt: "Nov 3, 2026",
    });
    expect(email.html).not.toContain("<script>alert(1)</script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).not.toContain("<img src=x");
  });

  it("puts carrier, tracking number, and tracking link in the shipping email", async () => {
    const email = await renderEmail("shipping-confirmation", {
      ...EMAIL_TEMPLATES["shipping-confirmation"].Component.PreviewProps,
      carrier: "DHL Express",
      trackingNumber: "JD014600006281234567",
      trackingUrl: "https://www.dhl.com/track?id=JD014600006281234567",
    });
    expect(email.subject).toBe("Your order VV-001042 is on its way");
    expect(email.html).toContain("DHL Express");
    expect(email.html).toContain("JD014600006281234567");
    expect(email.html).toContain('href="https://www.dhl.com/track?id=JD014600006281234567"');
    expect(email.text).toContain("JD014600006281234567");

    const updated = await renderEmail("shipping-confirmation", {
      ...EMAIL_TEMPLATES["shipping-confirmation"].Component.PreviewProps,
      updated: true,
    });
    expect(updated.subject).toBe("Updated tracking for order VV-001042");
  });

  it("flags orders that need attention in the store notification subject", async () => {
    const email = await renderEmail("admin-new-order", {
      ...EMAIL_TEMPLATES["admin-new-order"].Component.PreviewProps,
      attention: "Stock was no longer available",
    });
    expect(email.subject).toMatch(/^\[Needs attention\] New order VV-001042/);
    expect(email.html).toContain("/admin/orders/");
  });

  it("words full and partial refunds differently", async () => {
    const props = EMAIL_TEMPLATES.refund.Component.PreviewProps;
    expect((await renderEmail("refund", { ...props, fullRefund: true })).html).toContain(
      "Refunded in full",
    );
    expect((await renderEmail("refund", { ...props, fullRefund: false })).html).toContain(
      "Refund issued",
    );
  });
});

describe("Resend error classification", () => {
  it("retries outages and rate limits, not bad requests", () => {
    expect(isTransientResendError({ name: "rate_limit_exceeded", statusCode: 429 })).toBe(true);
    expect(isTransientResendError({ name: "application_error", statusCode: 500 })).toBe(true);
    expect(isTransientResendError({ statusCode: 503 })).toBe(true);
    expect(isTransientResendError({ name: "validation_error", statusCode: 422 })).toBe(false);
    expect(isTransientResendError({ name: "invalid_from_address", statusCode: 422 })).toBe(false);
    expect(isTransientResendError({ name: "invalid_api_key", statusCode: 403 })).toBe(false);
  });
});
