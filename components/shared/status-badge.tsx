import { Badge } from "@/components/ui/badge";
import {
  FULFILLMENT_STATUS_META,
  ORDER_STAGE_META,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
  SHIPMENT_STATUS_META,
  type FulfillmentStatus,
  type OrderStage,
  type OrderStatus,
  type PaymentStatus,
  type ShipmentStatus,
  type StatusTone,
} from "@/lib/format/order-status";
import { PAYMENT_STATE_META, type PaymentState } from "@/lib/format/payment-state";
import { cn } from "@/lib/utils";

const toneClasses: Record<StatusTone, string> = {
  neutral: "border-border bg-transparent text-foreground",
  info: "border-info/30 bg-info/10 text-info",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-destructive/30 bg-destructive/10 text-destructive",
};

type StatusBadgeProps =
  | { kind: "order"; status: OrderStatus; className?: string }
  | { kind: "payment"; status: PaymentStatus; className?: string }
  | { kind: "fulfillment"; status: FulfillmentStatus; className?: string }
  /** One payment attempt (Stripe or PayPal), derived with `paymentState`. */
  | { kind: "attempt"; status: PaymentState; className?: string }
  /** The combined workflow stage (`orderStage`). */
  | { kind: "stage"; status: OrderStage; className?: string }
  | { kind: "shipment"; status: ShipmentStatus; className?: string };

function getMeta(props: StatusBadgeProps): {
  label: string;
  tone: StatusTone;
  description?: string;
} {
  switch (props.kind) {
    case "order":
      return ORDER_STATUS_META[props.status];
    case "payment":
      return PAYMENT_STATUS_META[props.status];
    case "fulfillment":
      return FULFILLMENT_STATUS_META[props.status];
    case "attempt":
      return PAYMENT_STATE_META[props.status];
    case "stage":
      return ORDER_STAGE_META[props.status];
    case "shipment":
      return SHIPMENT_STATUS_META[props.status];
  }
}

/** Colour-coded status pill. The label is always text, never colour alone. */
export function StatusBadge(props: StatusBadgeProps) {
  const meta = getMeta(props);

  return (
    <Badge
      variant="outline"
      title={meta.description}
      className={cn("eyebrow h-6 px-2", toneClasses[meta.tone], props.className)}
    >
      {meta.label}
    </Badge>
  );
}
