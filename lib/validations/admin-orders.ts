import { z } from "zod";

import { CARRIER_CODES } from "@/lib/fulfillment/carriers";
import {
  FULFILLMENT_STATUSES,
  isFulfillmentStatus,
  isOrderStage,
  isPaymentStatus,
  type FulfillmentStatus,
  type OrderStage,
  type PaymentStatus,
} from "@/lib/format/order-status";
import { idSchema } from "@/lib/validations/common";

// -----------------------------------------------------------------------------
// Order list filters (URL search params → typed filters; shared by the list
// page and the CSV export so both always agree)
// -----------------------------------------------------------------------------

export const ORDER_SORTS = ["placed", "total", "number"] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];

export type AdminOrderFilters = {
  q: string;
  stage?: OrderStage;
  payment?: PaymentStatus;
  fulfillment?: FulfillmentStatus;
  provider?: "STRIPE" | "PAYPAL";
  attention: boolean;
  /** Inclusive dates (YYYY-MM-DD, UTC). */
  from?: string;
  to?: string;
  sort: OrderSort;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
};

type Params = Record<string, string | string[] | undefined>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseOrderFilters(params: Params | URLSearchParams): AdminOrderFilters {
  const get = (key: string) => {
    const value = params instanceof URLSearchParams ? params.get(key) : params[key];
    return typeof value === "string" ? value.slice(0, 100) : "";
  };
  const stage = get("stage");
  const payment = get("payment");
  const fulfillment = get("fulfillment");
  const provider = get("provider");
  const sort = get("sort");
  const from = get("from");
  const to = get("to");
  return {
    q: get("q").trim(),
    stage: isOrderStage(stage) ? stage : undefined,
    payment: isPaymentStatus(payment) ? payment : undefined,
    fulfillment: isFulfillmentStatus(fulfillment) ? fulfillment : undefined,
    provider: provider === "STRIPE" || provider === "PAYPAL" ? provider : undefined,
    attention: get("attention") === "1",
    from: DATE.test(from) ? from : undefined,
    to: DATE.test(to) ? to : undefined,
    sort: (ORDER_SORTS as readonly string[]).includes(sort) ? (sort as OrderSort) : "placed",
    dir: get("dir") === "asc" ? "asc" : "desc",
    page: Math.min(10_000, Math.max(1, Number.parseInt(get("page"), 10) || 1)),
    pageSize: 25,
  };
}

export function hasActiveFilters(filters: AdminOrderFilters) {
  return Boolean(
    filters.q ||
    filters.stage ||
    filters.payment ||
    filters.fulfillment ||
    filters.provider ||
    filters.attention ||
    filters.from ||
    filters.to,
  );
}

// -----------------------------------------------------------------------------
// Admin order actions
// -----------------------------------------------------------------------------

const expected = z.enum(FULFILLMENT_STATUSES).optional();

export const fulfillmentStepSchema = z.object({
  orderId: idSchema,
  /** The fulfillment status the admin was looking at (stale screens are refused). */
  expected,
});

export const shipmentDetailsSchema = z.object({
  carrierCode: z.enum(CARRIER_CODES, { message: "Choose a carrier" }),
  carrierName: z.string().trim().max(80).optional(),
  trackingNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9 -]{2,63}$/, "Enter a valid tracking number"),
  trackingUrl: z
    .string()
    .trim()
    .max(500)
    .refine((value) => value === "" || value.startsWith("https://"), {
      message: "Tracking links must start with https://",
    })
    .optional(),
});

export const createShipmentSchema = shipmentDetailsSchema.extend({
  orderId: idSchema,
  note: z.string().trim().max(500).optional(),
});

export const updateShipmentSchema = shipmentDetailsSchema.extend({ shipmentId: idSchema });

export const returnOrderSchema = fulfillmentStepSchema.extend({
  restock: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

export const cancelOrderSchema = z.object({
  orderId: idSchema,
  reason: z.string().trim().min(3, "Say why the order is cancelled").max(255),
  /** Also refund whatever is still refundable, through the payment provider. */
  refund: z.boolean().default(false),
});

export const orderNoteSchema = z.object({
  orderId: idSchema,
  body: z.string().trim().min(1, "Write a note first").max(2000),
});
