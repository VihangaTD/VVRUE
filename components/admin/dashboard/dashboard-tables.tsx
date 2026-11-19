"use client";

import { DataTable, type AdminColumn } from "@/components/admin/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import type { DashboardData } from "@/lib/admin/dashboard";
import { formatPrice } from "@/lib/format/currency";
import { formatDateTime } from "@/lib/format/date";
import { formatOrderNumber } from "@/lib/format/order-status";

type RecentOrder = DashboardData["recentOrders"][number];
type LowStockRow = DashboardData["lowStock"][number];

const orderColumns: AdminColumn<RecentOrder>[] = [
  {
    id: "order",
    header: "Order",
    cell: ({ row }) => (
      <span className="font-mono text-xs">{formatOrderNumber(row.original.orderNumber)}</span>
    ),
  },
  {
    id: "customer",
    header: "Customer",
    cell: ({ row }) => <span className="block max-w-56 truncate">{row.original.email}</span>,
  },
  {
    id: "placed",
    header: "Placed",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-muted-foreground">
        {formatDateTime(row.original.placedAt)}
      </span>
    ),
  },
  {
    id: "payment",
    header: "Payment",
    cell: ({ row }) => <StatusBadge kind="payment" status={row.original.paymentStatus} />,
  },
  {
    id: "fulfillment",
    header: "Fulfilment",
    cell: ({ row }) => <StatusBadge kind="fulfillment" status={row.original.fulfillmentStatus} />,
  },
  {
    id: "total",
    header: () => <span className="block text-right">Total</span>,
    cell: ({ row }) => (
      <span className="block text-right font-mono tabular-nums">
        {formatPrice(row.original.total, row.original.currency)}
      </span>
    ),
  },
];

export function RecentOrdersTable({ orders }: { orders: RecentOrder[] }) {
  return (
    <DataTable
      caption="Recent orders"
      columns={orderColumns}
      data={orders}
      getRowId={(order) => order.id}
      empty={
        <EmptyState
          title="No orders yet"
          description="Orders appear here as soon as shoppers check out."
          className="py-10"
        />
      }
      mobileCard={(order) => (
        <div className="space-y-2 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs">{formatOrderNumber(order.orderNumber)}</span>
            <span className="font-mono tabular-nums">
              {formatPrice(order.total, order.currency)}
            </span>
          </div>
          <p className="truncate text-muted-foreground">{order.email}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge kind="payment" status={order.paymentStatus} />
            <StatusBadge kind="fulfillment" status={order.fulfillmentStatus} />
            <span className="ml-auto text-xs text-muted-foreground">
              {formatDateTime(order.placedAt)}
            </span>
          </div>
        </div>
      )}
    />
  );
}

const lowStockColumns: AdminColumn<LowStockRow>[] = [
  {
    id: "product",
    header: "Product",
    cell: ({ row }) => <span className="block max-w-48 truncate">{row.original.productName}</span>,
  },
  {
    id: "variant",
    header: "Variant",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-muted-foreground">
        {row.original.color} / {row.original.size}
      </span>
    ),
  },
  {
    id: "available",
    header: () => <span className="block text-right">Available</span>,
    cell: ({ row }) => (
      <span
        className={`block text-right font-mono tabular-nums ${row.original.available <= 0 ? "text-destructive" : "text-highlight"}`}
      >
        {row.original.available}
        <span className="text-muted-foreground"> / {row.original.threshold}</span>
      </span>
    ),
  },
];

export function LowStockTable({ rows }: { rows: LowStockRow[] }) {
  return (
    <DataTable
      caption="Low-stock variants"
      columns={lowStockColumns}
      data={rows}
      getRowId={(row) => row.id}
      empty={
        <p className="py-6 text-center text-sm text-muted-foreground">
          Every active variant is above its low-stock threshold.
        </p>
      }
    />
  );
}
