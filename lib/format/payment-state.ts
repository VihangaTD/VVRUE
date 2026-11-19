/**
 * The state of one payment attempt as the admin sees it, derived from the
 * attempt's status and its refunds. Browser-safe (no server imports).
 */
import type { PaymentAttemptStatus, RefundStatus } from "@/lib/generated/prisma/enums";

import type { StatusTone } from "@/lib/format/order-status";

/** Refund reason marking a PayPal reversal (dispute or chargeback). */
export const REVERSAL_REASON = "Reversed by PayPal (dispute or chargeback)";

export const PROVIDER_LABEL = { STRIPE: "Card (Stripe)", PAYPAL: "PayPal" } as const;

export type PaymentState =
  "pending" | "completed" | "failed" | "cancelled" | "partially_refunded" | "refunded" | "reversed";

export const PAYMENT_STATE_META: Record<PaymentState, { label: string; tone: StatusTone }> = {
  pending: { label: "Pending", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  partially_refunded: { label: "Partially refunded", tone: "warning" },
  refunded: { label: "Refunded", tone: "neutral" },
  reversed: { label: "Reversed", tone: "danger" },
};

export function paymentState(payment: {
  status: PaymentAttemptStatus;
  amount: number;
  amountRefunded: number;
  refunds: ReadonlyArray<{ status: RefundStatus; reason: string | null }>;
}): PaymentState {
  switch (payment.status) {
    case "PENDING":
    case "REQUIRES_ACTION":
      return "pending";
    case "FAILED":
      return "failed";
    case "CANCELLED":
    case "EXPIRED":
      return "cancelled";
    case "SUCCEEDED":
      break;
  }
  if (
    payment.refunds.some(
      (refund) => refund.status === "SUCCEEDED" && refund.reason === REVERSAL_REASON,
    )
  ) {
    return "reversed";
  }
  if (payment.amountRefunded >= payment.amount) return "refunded";
  if (payment.amountRefunded > 0) return "partially_refunded";
  return "completed";
}
