import { describe, expect, it } from "vitest";

import {
  FULFILLMENT_STATUSES,
  FULFILLMENT_STATUS_META,
  ORDER_STATUSES,
  ORDER_STATUS_META,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_META,
  canTransitionFulfillmentStatus,
  canTransitionOrderStatus,
  canTransitionPaymentStatus,
  formatFulfillmentStatus,
  formatOrderNumber,
  formatOrderStatus,
  formatPaymentStatus,
  getNextOrderStatuses,
  isFulfillmentStatus,
  isOrderStatus,
  isPaymentStatus,
  isTerminalOrderStatus,
  parseOrderNumber,
} from "@/lib/format/order-status";

describe("status metadata", () => {
  it("covers every enum value from the Prisma schema", () => {
    for (const status of ORDER_STATUSES) expect(ORDER_STATUS_META[status].label).toBeTruthy();
    for (const status of PAYMENT_STATUSES) expect(PAYMENT_STATUS_META[status].label).toBeTruthy();
    for (const status of FULFILLMENT_STATUSES) {
      expect(FULFILLMENT_STATUS_META[status].label).toBeTruthy();
    }
  });

  it("formats labels", () => {
    expect(formatOrderStatus("CONFIRMED")).toBe("Confirmed");
    expect(formatPaymentStatus("PARTIALLY_REFUNDED")).toBe("Partially refunded");
    expect(formatFulfillmentStatus("SHIPPED")).toBe("Shipped");
  });
});

describe("order lifecycle", () => {
  it("allows pending → confirmed → completed", () => {
    expect(canTransitionOrderStatus("PENDING", "CONFIRMED")).toBe(true);
    expect(canTransitionOrderStatus("CONFIRMED", "COMPLETED")).toBe(true);
  });

  it("blocks skipping confirmation and leaving terminal states", () => {
    expect(canTransitionOrderStatus("PENDING", "COMPLETED")).toBe(false);
    expect(canTransitionOrderStatus("CANCELLED", "CONFIRMED")).toBe(false);
    expect(isTerminalOrderStatus("COMPLETED")).toBe(true);
    expect(isTerminalOrderStatus("CANCELLED")).toBe(true);
    expect(getNextOrderStatuses("PENDING")).toEqual(["CONFIRMED", "CANCELLED"]);
  });
});

describe("payment and fulfillment are independent", () => {
  it("validates payment transitions", () => {
    expect(canTransitionPaymentStatus("UNPAID", "PAID")).toBe(true);
    expect(canTransitionPaymentStatus("PAID", "PARTIALLY_REFUNDED")).toBe(true);
    expect(canTransitionPaymentStatus("REFUNDED", "PAID")).toBe(false);
    expect(canTransitionPaymentStatus("UNPAID", "REFUNDED")).toBe(false);
  });

  it("validates fulfillment transitions", () => {
    expect(canTransitionFulfillmentStatus("UNFULFILLED", "PROCESSING")).toBe(true);
    expect(canTransitionFulfillmentStatus("PROCESSING", "PACKED")).toBe(true);
    expect(canTransitionFulfillmentStatus("PACKED", "SHIPPED")).toBe(true);
    // No skipping steps: an order is packed before it ships.
    expect(canTransitionFulfillmentStatus("PROCESSING", "SHIPPED")).toBe(false);
    expect(canTransitionFulfillmentStatus("UNFULFILLED", "SHIPPED")).toBe(false);
    expect(canTransitionFulfillmentStatus("SHIPPED", "PACKED")).toBe(false);
    expect(canTransitionFulfillmentStatus("SHIPPED", "DELIVERED")).toBe(true);
    expect(canTransitionFulfillmentStatus("DELIVERED", "PROCESSING")).toBe(false);
    expect(canTransitionFulfillmentStatus("RETURNED", "SHIPPED")).toBe(false);
  });
});

describe("type guards and order numbers", () => {
  it("validates untrusted status strings", () => {
    expect(isOrderStatus("CONFIRMED")).toBe(true);
    expect(isOrderStatus("confirmed")).toBe(false);
    expect(isOrderStatus(42)).toBe(false);
    expect(isPaymentStatus("FAILED")).toBe(true);
    expect(isPaymentStatus("SHIPPED")).toBe(false);
    expect(isFulfillmentStatus("SHIPPED")).toBe(true);
  });

  it("formats and parses order numbers", () => {
    expect(formatOrderNumber(1042)).toBe("VV-001042");
    expect(() => formatOrderNumber(-1)).toThrow(RangeError);
    expect(parseOrderNumber("VV-001042")).toBe(1042);
    expect(parseOrderNumber("vv1042")).toBe(1042);
    expect(parseOrderNumber(" 1042 ")).toBe(1042);
    expect(parseOrderNumber("VV-ABC")).toBeNull();
    expect(parseOrderNumber("0")).toBeNull();
  });
});
