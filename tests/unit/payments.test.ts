// @vitest-environment node
import { describe, expect, it } from "vitest";

import { paymentState, REVERSAL_REASON } from "@/lib/format/payment-state";
import { fromProviderDecimal, toProviderDecimal } from "@/lib/payments/amounts";
import { VV_STRIPE_APPEARANCE } from "@/lib/payments/appearance";

describe("provider amounts", () => {
  it("converts minor units to PayPal decimals and back exactly", () => {
    expect(toProviderDecimal(1234, "USD")).toBe("12.34");
    expect(toProviderDecimal(5, "USD")).toBe("0.05");
    expect(toProviderDecimal(0, "EUR")).toBe("0.00");
    expect(toProviderDecimal(1500, "JPY")).toBe("1500");
    expect(fromProviderDecimal("12.34", "USD")).toBe(1234);
    expect(fromProviderDecimal("12.3", "USD")).toBe(1230);
    expect(fromProviderDecimal("7", "USD")).toBe(700);
    expect(() => fromProviderDecimal("1.234", "USD")).toThrow(/decimals/);
    expect(() => fromProviderDecimal("1e3", "USD")).toThrow(/Invalid/);
  });
});

describe("Stripe appearance", () => {
  it("uses the VVRUE palette with square corners", () => {
    expect(VV_STRIPE_APPEARANCE.variables).toMatchObject({
      colorPrimary: "#181817",
      colorDanger: "#A44C32",
      borderRadius: "0px",
    });
  });
});

describe("paymentState", () => {
  const base = { amount: 5000, amountRefunded: 0, refunds: [] };
  it("maps attempt statuses to admin payment states", () => {
    expect(paymentState({ ...base, status: "PENDING" })).toBe("pending");
    expect(paymentState({ ...base, status: "REQUIRES_ACTION" })).toBe("pending");
    expect(paymentState({ ...base, status: "FAILED" })).toBe("failed");
    expect(paymentState({ ...base, status: "CANCELLED" })).toBe("cancelled");
    expect(paymentState({ ...base, status: "EXPIRED" })).toBe("cancelled");
    expect(paymentState({ ...base, status: "SUCCEEDED" })).toBe("completed");
  });

  it("derives refunds and reversals from what was refunded", () => {
    expect(paymentState({ ...base, status: "SUCCEEDED", amountRefunded: 1000 })).toBe(
      "partially_refunded",
    );
    expect(paymentState({ ...base, status: "SUCCEEDED", amountRefunded: 5000 })).toBe("refunded");
    expect(
      paymentState({
        ...base,
        status: "SUCCEEDED",
        amountRefunded: 5000,
        refunds: [{ status: "SUCCEEDED", reason: REVERSAL_REASON }],
      }),
    ).toBe("reversed");
    // A reversal still pending isn't one yet.
    expect(
      paymentState({
        ...base,
        status: "SUCCEEDED",
        refunds: [{ status: "PENDING", reason: REVERSAL_REASON }],
      }),
    ).toBe("completed");
  });
});
