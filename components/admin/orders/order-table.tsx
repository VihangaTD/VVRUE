"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, CircleAlert, ExternalLink } from "lucide-react";
import Link from "next/link";

import { DataTable, type AdminColumn } from "@/components/admin/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatPrice } from "@/lib/format/currency";
import { formatDateTime } from "@/lib/format/date";
import { formatOrderNumber } from "@/lib/format/order-status";
import type {
  FulfillmentStatus,
  OrderStage,
  PaymentStatus,
  ShipmentStatus,
} from "@/lib/format/order-status";
import { PROVIDER_LABEL } from "@/lib/format/payment-state";
import type { OrderSort } from "@/lib/validations/admin-orders";

export type OrderRow = {
  id: string;
  orderNumber: number;
  placedAt: Date;
  email: string;
  customerName: string | null;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  stage: OrderStage;
  paymentProvider: "STRIPE" | "PAYPAL" | null;
  paymentMethod: string | null;
  requiresAttention: boolean;
  total: number;
  currency: string;
  units: number;
  shipment: {
    status: ShipmentStatus;
    carrier: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
  } | null;
};

/** Sortable column links, computed on the server from the current URL. */
export type SortLinks = Record<OrderSort, { href: string; direction: "asc" | "desc" | null }>;

function SortHeader({
  label,
  link,
  align,
}: {
  label: string;
  link: SortLinks[OrderSort];
  align?: "right";
}) {
  const Icon =
    link.direction === "asc" ? ArrowUp : link.direction === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <Link
      href={link.href}
      className={`inline-flex items-center gap-1 hover:text-foreground ${align === "right" ? "w-full justify-end" : ""}`}
      aria-label={`Sort by ${label.toLowerCase()}${link.direction ? ` (currently ${link.direction === "asc" ? "ascending" : "descending"})` : ""}`}
    >
      {label}
      <Icon aria-hidden="true" className="size-3" />
    </Link>
  );
}

function OrderLink({ order }: { order: OrderRow }) {
  return (
    <Link
      href={`/admin/orders/${order.id}`}
      className="inline-flex items-center gap-1.5 font-mono text-xs underline-offset-4 hover:underline"
    >
      {formatOrderNumber(order.orderNumber)}
      {order.requiresAttention ? (
        <CircleAlert aria-label="Needs attention" className="size-3.5 text-destructive" />
      ) : null}
    </Link>
  );
}

function paymentMethodLabel(order: OrderRow) {
  if (!order.paymentProvider) return null;
  const method =
    order.paymentMethod && order.paymentMethod !== "paypal" ? ` · ${order.paymentMethod}` : "";
  return `${PROVIDER_LABEL[order.paymentProvider]}${method}`;
}

function Tracking({ shipment }: { shipment: OrderRow["shipment"] }) {
  if (!shipment?.trackingNumber) return <span className="text-muted-foreground">—</span>;
  return shipment.trackingUrl ? (
    <a
      href={shipment.trackingUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-mono text-xs underline-offset-4 hover:underline"
      title={shipment.carrier ?? undefined}
    >
      {shipment.trackingNumber}
      <ExternalLink aria-hidden="true" className="size-3" />
      <span className="sr-only">(opens carrier tracking)</span>
    </a>
  ) : (
    <span className="font-mono text-xs" title={shipment.carrier ?? undefined}>
      {shipment.trackingNumber}
    </span>
  );
}

function columns(sort: SortLinks): AdminColumn<OrderRow>[] {
  return [
    {
      id: "order",
      header: () => <SortHeader label="Order" link={sort.number} />,
      cell: ({ row }) => <OrderLink order={row.original} />,
    },
    {
      id: "placed",
      header: () => <SortHeader label="Date" link={sort.placed} />,
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {formatDateTime(row.original.placedAt)}
        </span>
      ),
    },
    {
      id: "customer",
      header: "Customer",
      cell: ({ row }) => (
        <span className="block max-w-52">
          <span className="block truncate">{row.original.customerName ?? "—"}</span>
          <span className="block truncate text-xs text-muted-foreground">{row.original.email}</span>
        </span>
      ),
    },
    {
      id: "total",
      header: () => <SortHeader label="Total" link={sort.total} align="right" />,
      cell: ({ row }) => (
        <span className="block text-right font-mono tabular-nums">
          {formatPrice(row.original.total, row.original.currency)}
        </span>
      ),
    },
    {
      id: "payment",
      header: "Payment",
      cell: ({ row }) => (
        <span className="flex flex-col items-start gap-1">
          <StatusBadge kind="payment" status={row.original.paymentStatus} />
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            {paymentMethodLabel(row.original) ?? "—"}
          </span>
        </span>
      ),
    },
    {
      id: "fulfillment",
      header: "Fulfilment",
      cell: ({ row }) =>
        row.original.stage === "CANCELLED" ? (
          <StatusBadge kind="stage" status="CANCELLED" />
        ) : (
          <StatusBadge kind="fulfillment" status={row.original.fulfillmentStatus} />
        ),
    },
    {
      id: "shipping",
      header: "Shipping",
      cell: ({ row }) =>
        row.original.shipment ? (
          <StatusBadge kind="shipment" status={row.original.shipment.status} />
        ) : (
          <span className="whitespace-nowrap text-muted-foreground">Not shipped</span>
        ),
    },
    {
      id: "tracking",
      header: "Tracking",
      cell: ({ row }) => <Tracking shipment={row.original.shipment} />,
    },
  ];
}

export function OrderTable({
  rows,
  filtered,
  sort,
}: {
  rows: OrderRow[];
  filtered: boolean;
  sort: SortLinks;
}) {
  return (
    <DataTable
      caption="Orders"
      columns={columns(sort)}
      data={rows}
      getRowId={(order) => order.id}
      empty={
        <EmptyState
          title={filtered ? "No matching orders" : "No orders yet"}
          description={
            filtered
              ? "Try another search or clear the filters."
              : "Orders appear here as soon as shoppers check out."
          }
          className="py-10"
        />
      }
      mobileCard={(order) => (
        <div className="space-y-2 text-sm">
          <div className="flex items-center justify-between gap-2">
            <OrderLink order={order} />
            <span className="font-mono tabular-nums">
              {formatPrice(order.total, order.currency)}
            </span>
          </div>
          <p className="truncate">
            {order.customerName ?? order.email}
            {order.customerName ? (
              <span className="text-muted-foreground"> · {order.email}</span>
            ) : null}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge kind="stage" status={order.stage} />
            <StatusBadge kind="payment" status={order.paymentStatus} />
            {order.shipment ? <StatusBadge kind="shipment" status={order.shipment.status} /> : null}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <Tracking shipment={order.shipment} />
            <span>{formatDateTime(order.placedAt)}</span>
          </div>
        </div>
      )}
    />
  );
}
