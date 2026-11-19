/**
 * Display metadata and lifecycle rules for the three independent order
 * statuses. Values come straight from the Prisma enums (browser-safe import),
 * so the database and UI can never drift apart.
 *
 * - OrderStatus:       overall lifecycle (pending → confirmed → completed / cancelled)
 * - PaymentStatus:     money (unpaid → paid → refunded), driven by providers
 * - FulfillmentStatus: goods (unfulfilled → processing → packed → shipped → delivered)
 * - ShipmentStatus:    one parcel (pending → shipped → delivered)
 *
 * `orderStage` combines them into the single workflow staff work through
 * (pending payment → paid → processing → packed → shipped → delivered, or
 * cancelled / returned) without ever storing a mixed status.
 */
import { BRAND } from "@/lib/brand";
import {
  FulfillmentStatus,
  OrderStatus,
  PaymentStatus,
  ShipmentStatus,
} from "@/lib/generated/prisma/enums";

export { FulfillmentStatus, OrderStatus, PaymentStatus, ShipmentStatus };

export const ORDER_STATUSES = Object.values(OrderStatus);
export const PAYMENT_STATUSES = Object.values(PaymentStatus);
export const FULFILLMENT_STATUSES = Object.values(FulfillmentStatus);
export const SHIPMENT_STATUSES = Object.values(ShipmentStatus);

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

type StatusMeta = {
  label: string;
  description: string;
  tone: StatusTone;
};

export const ORDER_STATUS_META = {
  PENDING: {
    label: "Pending",
    description: "Order placed, waiting for payment confirmation.",
    tone: "neutral",
  },
  CONFIRMED: {
    label: "Confirmed",
    description: "Payment received. The order is being prepared.",
    tone: "info",
  },
  COMPLETED: {
    label: "Completed",
    description: "Delivered and closed.",
    tone: "success",
  },
  CANCELLED: {
    label: "Cancelled",
    description: "This order was cancelled and will not ship.",
    tone: "danger",
  },
} as const satisfies Record<OrderStatus, StatusMeta>;

export const PAYMENT_STATUS_META = {
  UNPAID: { label: "Unpaid", description: "No successful payment yet.", tone: "neutral" },
  PENDING: {
    label: "Processing",
    description: "The payment provider is still confirming this payment.",
    tone: "warning",
  },
  PAID: { label: "Paid", description: "Payment captured in full.", tone: "success" },
  PARTIALLY_REFUNDED: {
    label: "Partially refunded",
    description: "Part of the payment was refunded.",
    tone: "warning",
  },
  REFUNDED: { label: "Refunded", description: "The full amount was refunded.", tone: "neutral" },
  FAILED: { label: "Failed", description: "The payment attempt failed.", tone: "danger" },
} as const satisfies Record<PaymentStatus, StatusMeta>;

export const FULFILLMENT_STATUS_META = {
  UNFULFILLED: {
    label: "Unfulfilled",
    description: "Not yet picked or packed.",
    tone: "neutral",
  },
  PROCESSING: {
    label: "Processing",
    description: "Your pieces are being picked, checked, and packed.",
    tone: "warning",
  },
  PACKED: {
    label: "Packed",
    description: "Packed and waiting for the carrier.",
    tone: "info",
  },
  SHIPPED: { label: "Shipped", description: "Handed to the carrier and on its way.", tone: "info" },
  DELIVERED: {
    label: "Delivered",
    description: "The carrier marked this order as delivered.",
    tone: "success",
  },
  RETURNED: {
    label: "Returned",
    description: "The parcel came back to us.",
    tone: "danger",
  },
} as const satisfies Record<FulfillmentStatus, StatusMeta>;

export const SHIPMENT_STATUS_META = {
  PENDING: {
    label: "Label created",
    description: "Tracking assigned; not handed to the carrier yet.",
    tone: "neutral",
  },
  SHIPPED: { label: "Shipped", description: "Handed to the carrier.", tone: "info" },
  IN_TRANSIT: { label: "In transit", description: "On its way.", tone: "info" },
  DELIVERED: { label: "Delivered", description: "Delivered to the customer.", tone: "success" },
  RETURNED: { label: "Returned", description: "Came back to us.", tone: "danger" },
  FAILED: { label: "Failed", description: "The carrier couldn't deliver it.", tone: "danger" },
  CANCELLED: { label: "Cancelled", description: "Voided before it shipped.", tone: "neutral" },
} as const satisfies Record<ShipmentStatus, StatusMeta>;

/** Shipments that still count as the order's live parcel (only one at a time). */
export const OPEN_SHIPMENT_STATUSES = ["PENDING", "SHIPPED", "IN_TRANSIT"] as const;

const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

/** Payment transitions are driven by provider events and refunds, not by hand. */
const PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  UNPAID: ["PENDING", "PAID", "FAILED"],
  PENDING: ["PAID", "FAILED"],
  FAILED: ["PENDING", "PAID"],
  PAID: ["PARTIALLY_REFUNDED", "REFUNDED"],
  PARTIALLY_REFUNDED: ["PARTIALLY_REFUNDED", "REFUNDED"],
  REFUNDED: [],
};

/** Fulfillment moves forward one step at a time; shipping needs a packed order. */
const FULFILLMENT_TRANSITIONS: Record<FulfillmentStatus, readonly FulfillmentStatus[]> = {
  UNFULFILLED: ["PROCESSING"],
  PROCESSING: ["PACKED"],
  PACKED: ["SHIPPED"],
  SHIPPED: ["DELIVERED", "RETURNED"],
  DELIVERED: ["RETURNED"],
  RETURNED: [],
};

/** Fulfillment states an order can still be cancelled from (nothing has left the building). */
export const CANCELLABLE_FULFILLMENT = ["UNFULFILLED", "PROCESSING", "PACKED"] as const;

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function canTransitionPaymentStatus(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_TRANSITIONS[from].includes(to);
}

export function canTransitionFulfillmentStatus(
  from: FulfillmentStatus,
  to: FulfillmentStatus,
): boolean {
  return FULFILLMENT_TRANSITIONS[from].includes(to);
}

export function getNextOrderStatuses(status: OrderStatus): readonly OrderStatus[] {
  return ORDER_TRANSITIONS[status];
}

export function getNextFulfillmentStatuses(
  status: FulfillmentStatus,
): readonly FulfillmentStatus[] {
  return FULFILLMENT_TRANSITIONS[status];
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return ORDER_TRANSITIONS[status].length === 0;
}

function isMember<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

export function isOrderStatus(value: unknown): value is OrderStatus {
  return isMember(ORDER_STATUSES, value);
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return isMember(PAYMENT_STATUSES, value);
}

export function isFulfillmentStatus(value: unknown): value is FulfillmentStatus {
  return isMember(FULFILLMENT_STATUSES, value);
}

export function formatOrderStatus(status: OrderStatus): string {
  return ORDER_STATUS_META[status].label;
}

export function formatPaymentStatus(status: PaymentStatus): string {
  return PAYMENT_STATUS_META[status].label;
}

export function formatFulfillmentStatus(status: FulfillmentStatus): string {
  return FULFILLMENT_STATUS_META[status].label;
}

// -----------------------------------------------------------------------------
// Combined workflow stage (display and filtering only; never stored)
// -----------------------------------------------------------------------------

export const ORDER_STAGES = [
  "PENDING_PAYMENT",
  "PAID",
  "PROCESSING",
  "PACKED",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
  "RETURNED",
] as const;

export type OrderStage = (typeof ORDER_STAGES)[number];

export const ORDER_STAGE_META = {
  PENDING_PAYMENT: {
    label: "Pending payment",
    description: "Waiting for a verified payment.",
    tone: "neutral",
  },
  PAID: { label: "Paid", description: "Paid and ready to fulfil.", tone: "warning" },
  PROCESSING: { label: "Processing", description: "Being picked and checked.", tone: "warning" },
  PACKED: { label: "Packed", description: "Packed, waiting for the carrier.", tone: "info" },
  SHIPPED: { label: "Shipped", description: "With the carrier.", tone: "info" },
  DELIVERED: { label: "Delivered", description: "Delivered to the customer.", tone: "success" },
  CANCELLED: { label: "Cancelled", description: "Cancelled; won't ship.", tone: "danger" },
  RETURNED: { label: "Returned", description: "Came back to us.", tone: "danger" },
} as const satisfies Record<OrderStage, StatusMeta>;

export function orderStage(order: {
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
}): OrderStage {
  if (order.status === "CANCELLED") return "CANCELLED";
  switch (order.fulfillmentStatus) {
    case "RETURNED":
      return "RETURNED";
    case "DELIVERED":
      return "DELIVERED";
    case "SHIPPED":
      return "SHIPPED";
    case "PACKED":
      return "PACKED";
    case "PROCESSING":
      return "PROCESSING";
    case "UNFULFILLED":
      break;
  }
  return order.status === "PENDING" ? "PENDING_PAYMENT" : "PAID";
}

export function isOrderStage(value: unknown): value is OrderStage {
  return isMember(ORDER_STAGES, value);
}

export function isShipmentStatus(value: unknown): value is ShipmentStatus {
  return isMember(SHIPMENT_STATUSES, value);
}

/** Human-friendly order reference, e.g. 1042 -> "VV-001042" (prefix: BRAND.orderPrefix). */
export function formatOrderNumber(orderNumber: number): string {
  if (!Number.isSafeInteger(orderNumber) || orderNumber < 0) {
    throw new RangeError(`Invalid order number: ${orderNumber}`);
  }
  return `${BRAND.orderPrefix}-${String(orderNumber).padStart(6, "0")}`;
}

/**
 * Parses "VV-001042", "VVRUE-001042", "vv1042" or "1042" back to 1042; null
 * when malformed. Both prefixes are accepted so references from before and
 * after any prefix change keep working.
 */
export function parseOrderNumber(input: string): number | null {
  const match = /^(?:(?:vvrue|vv)-?)?0*(\d{1,10})$/i.exec(input.trim());
  if (!match?.[1]) return null;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}
