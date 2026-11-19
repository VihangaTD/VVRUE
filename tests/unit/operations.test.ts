// @vitest-environment node
import { describe, expect, it } from "vitest";

import { productImageAlt } from "@/lib/format/alt";
import { redact, redactText } from "@/lib/observability/logger";
import { MAX_RANGE_DAYS, parseAnalyticsRange } from "@/lib/validations/analytics";

describe("analytics ranges", () => {
  const now = new Date("2026-11-04T15:30:00Z");

  it("defaults to the last 30 days, inclusive of today", () => {
    const range = parseAnalyticsRange({}, now);
    expect(range).toMatchObject({
      from: "2026-10-06",
      to: "2026-11-04",
      bucket: "day",
      preset: "30d",
    });
    expect(range.end.toISOString()).toBe("2026-11-05T00:00:00.000Z");
  });

  it("accepts custom ranges, clamps the future, and rejects nonsense", () => {
    expect(parseAnalyticsRange({ from: "2026-01-01", to: "2026-12-31" }, now)).toMatchObject({
      from: "2026-01-01",
      to: "2026-11-04",
      bucket: "month",
      preset: null,
    });
    expect(parseAnalyticsRange({ from: "2026-02-30", to: "2026-03-01" }, now).preset).toBe("30d");
    expect(parseAnalyticsRange({ from: "2026-05-01", to: "2026-04-01" }, now).preset).toBe("30d");
    expect(parseAnalyticsRange({ preset: "ytd" }, now)).toMatchObject({ from: "2026-01-01" });
    const huge = parseAnalyticsRange({ from: "2000-01-01", to: "2026-11-04" }, now);
    expect((huge.end.getTime() - huge.start.getTime()) / 86_400_000).toBeLessThanOrEqual(
      MAX_RANGE_DAYS + 1,
    );
  });
});

describe("log redaction", () => {
  it("masks secrets, tokens, and personal data", () => {
    const text = redactText(
      "charge failed for jane.doe@example.com key sk_live_51Habcdefghijkl whsec_abcdef123456 Bearer abc.def.ghijklmnop /orders/x?token=supersecret&ok=1 postgresql://vv:pw@db:5432/vv",
    );
    expect(text).not.toMatch(/jane\.doe|sk_live_51H|whsec_abcdef|abc\.def\.ghij|supersecret|vv:pw/);
    expect(text).toContain("j***@example.com");
    expect(text).toContain("token=[redacted]&ok=1");
  });

  it("drops sensitive keys and keeps errors useful", () => {
    const value = redact({
      password: "hunter2",
      headers: { authorization: "Bearer x", cookie: "vv_cart=1" },
      orderId: "abc",
      error: new Error("Payment for bob@example.com failed"),
    }) as Record<string, unknown>;
    expect(value.password).toBe("[redacted]");
    expect(value.headers).toEqual({ authorization: "[redacted]", cookie: "[redacted]" });
    expect(value.orderId).toBe("abc");
    expect(value.error).toMatchObject({
      name: "Error",
      message: "Payment for b***@example.com failed",
    });
  });
});

describe("image alt text", () => {
  it("uses the editor's alt, or describes the photo", () => {
    expect(productImageAlt({ alt: "Model wearing the tee" }, "Box Tee")).toBe(
      "Model wearing the tee",
    );
    expect(productImageAlt({ alt: " ", color: "Washed Black", type: "BACK" }, "Box Tee")).toBe(
      "Box Tee in Washed Black, back view",
    );
    expect(productImageAlt({ alt: "", type: "FRONT" }, "Box Tee")).toBe("Box Tee");
  });
});
