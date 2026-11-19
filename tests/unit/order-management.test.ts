import { describe, expect, it } from "vitest";

import { buildOrderTimeline } from "@/lib/admin/order-timeline";
import { findCarrier, isSafeTrackingUrl, trackingUrlFor } from "@/lib/fulfillment/carriers";
import { orderStage } from "@/lib/format/order-status";
import { hasActiveFilters, parseOrderFilters } from "@/lib/validations/admin-orders";

describe("carriers", () => {
  it("builds encoded tracking links and knows carriers without one", () => {
    expect(trackingUrlFor("ups", " 1Z 999 ")).toBe("https://www.ups.com/track?tracknum=1Z%20999");
    expect(trackingUrlFor("other", "ABC")).toBeNull();
    expect(trackingUrlFor("nope", "ABC")).toBeNull();
    expect(findCarrier("dhl")?.name).toBe("DHL Express");
  });

  it("accepts only plain https tracking links", () => {
    expect(isSafeTrackingUrl("https://track.example.com/123")).toBe(true);
    expect(isSafeTrackingUrl("http://track.example.com/123")).toBe(false);
    expect(isSafeTrackingUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeTrackingUrl("https://user:pass@example.com")).toBe(false);
    expect(isSafeTrackingUrl("not a url")).toBe(false);
  });
});

describe("orderStage", () => {
  const order = (
    status: "PENDING" | "CONFIRMED" | "COMPLETED" | "CANCELLED",
    fulfillmentStatus:
      "UNFULFILLED" | "PROCESSING" | "PACKED" | "SHIPPED" | "DELIVERED" | "RETURNED",
    paymentStatus: "UNPAID" | "PAID" | "REFUNDED" = "PAID",
  ) => orderStage({ status, fulfillmentStatus, paymentStatus });

  it("combines the separate statuses into one workflow stage", () => {
    expect(order("PENDING", "UNFULFILLED", "UNPAID")).toBe("PENDING_PAYMENT");
    expect(order("CONFIRMED", "UNFULFILLED")).toBe("PAID");
    expect(order("CONFIRMED", "PROCESSING")).toBe("PROCESSING");
    expect(order("CONFIRMED", "PACKED")).toBe("PACKED");
    expect(order("CONFIRMED", "SHIPPED")).toBe("SHIPPED");
    expect(order("COMPLETED", "DELIVERED")).toBe("DELIVERED");
    expect(order("COMPLETED", "RETURNED")).toBe("RETURNED");
    expect(order("CANCELLED", "PACKED", "REFUNDED")).toBe("CANCELLED");
  });
});

describe("order list filters", () => {
  it("parses only known values from the URL", () => {
    const filters = parseOrderFilters({
      q: "  vv-001042 ",
      stage: "SHIPPED",
      payment: "bogus",
      provider: "PAYPAL",
      from: "2026-11-01",
      to: "yesterday",
      sort: "total",
      dir: "asc",
      page: "-4",
    });
    expect(filters).toMatchObject({
      q: "vv-001042",
      stage: "SHIPPED",
      payment: undefined,
      provider: "PAYPAL",
      from: "2026-11-01",
      to: undefined,
      sort: "total",
      dir: "asc",
      page: 1,
    });
    expect(hasActiveFilters(filters)).toBe(true);
    expect(hasActiveFilters(parseOrderFilters(new URLSearchParams("sort=number")))).toBe(false);
    expect(parseOrderFilters({ sort: "drop table" }).sort).toBe("placed");
  });
});

describe("order timeline", () => {
  it("orders entries newest first and labels each kind", () => {
    const at = (minutes: number) => new Date(Date.UTC(2026, 10, 3, 10, minutes));
    const timeline = buildOrderTimeline(
      {
        id: "o1",
        placedAt: at(0),
        statusHistory: [
          {
            id: "h1",
            kind: "FULFILLMENT",
            fromStatus: "PROCESSING",
            toStatus: "PACKED",
            note: null,
            actorType: "ADMIN",
            createdAt: at(5),
            adminUser: { name: "Sam" },
          },
        ],
        refunds: [
          {
            id: "r1",
            amount: 500,
            currency: "USD",
            status: "SUCCEEDED",
            reason: "Late",
            createdAt: at(9),
            adminUser: null,
          },
        ],
        notes: [],
        emailEvents: [],
        outboxEvents: [
          {
            id: "e1",
            type: "shipment.created",
            status: "FAILED",
            attempts: 8,
            lastError: "boom",
            createdAt: at(7),
          },
        ],
      },
      { formatMoney: (amount) => `$${amount / 100}`, hasHandler: () => true },
    );
    expect(timeline.map((entry) => entry.title)).toEqual([
      "Refund $5 (succeeded)",
      "Tracking notification: failed after 8 attempts",
      "Fulfillment: Processing → Packed",
      "Order placed",
    ]);
    expect(timeline[2]?.actor).toBe("Sam");
  });
});
