"use client";

import Link from "next/link";

import { DataTable, type AdminColumn } from "@/components/admin/data-table";
import { REASON_LABEL, type AdjustmentReason } from "@/components/admin/inventory/reasons";
import { EmptyState } from "@/components/shared/empty-state";
import { formatDateTime } from "@/lib/format/date";
import { formatOrderNumber } from "@/lib/format/order-status";
import { cn } from "@/lib/utils";

export type LedgerRow = {
  id: string;
  createdAt: string;
  reason: AdjustmentReason;
  delta: number;
  stockAfter: number;
  note: string | null;
  sku: string;
  variant: string;
  productId: string;
  productName: string;
  orderNumber: number | null;
  admin: string | null;
};

function Delta({ value, after }: { value: number; after: number }) {
  return (
    <span className="font-mono whitespace-nowrap tabular-nums">
      <span className={cn(value > 0 ? "text-success" : "text-destructive")}>
        {value > 0 ? "+" : ""}
        {value}
      </span>
      <span className="text-muted-foreground"> → {after}</span>
    </span>
  );
}

const columns: AdminColumn<LedgerRow>[] = [
  {
    id: "time",
    header: "When",
    cell: ({ row }) => (
      <span className="text-xs whitespace-nowrap text-muted-foreground">
        {formatDateTime(row.original.createdAt)}
      </span>
    ),
  },
  {
    id: "variant",
    header: "Variant",
    cell: ({ row }) => (
      <div className="min-w-0">
        <Link
          href={`/admin/products/${row.original.productId}/edit#variants`}
          className="block max-w-56 truncate hover:underline"
        >
          {row.original.productName}
        </Link>
        <p className="text-xs text-muted-foreground">
          {row.original.variant} · <span className="font-mono">{row.original.sku}</span>
        </p>
      </div>
    ),
  },
  { id: "reason", header: "Reason", cell: ({ row }) => REASON_LABEL[row.original.reason] },
  {
    id: "change",
    header: "Change",
    cell: ({ row }) => <Delta value={row.original.delta} after={row.original.stockAfter} />,
  },
  {
    id: "source",
    header: "Source",
    cell: ({ row }) => (
      <span className="text-xs">
        {row.original.orderNumber
          ? `Order ${formatOrderNumber(row.original.orderNumber)}`
          : (row.original.admin ?? "System")}
        {row.original.note ? (
          <span className="block max-w-64 truncate text-muted-foreground">{row.original.note}</span>
        ) : null}
      </span>
    ),
  },
];

/** The append-only stock ledger: manual changes, sales, cancellations, returns. */
export function LedgerTable({ rows }: { rows: LedgerRow[] }) {
  return (
    <DataTable
      caption="Stock changes"
      columns={columns}
      data={rows}
      getRowId={(row) => row.id}
      empty={
        <EmptyState
          title="No stock changes"
          description="Adjustments, sales, and returns appear here."
          className="py-10"
        />
      }
      mobileCard={(row) => (
        <div className="space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium">{REASON_LABEL[row.reason]}</span>
            <Delta value={row.delta} after={row.stockAfter} />
          </div>
          <p className="truncate">{row.productName}</p>
          <p className="text-xs text-muted-foreground">
            {row.variant} · <span className="font-mono">{row.sku}</span> ·{" "}
            {formatDateTime(row.createdAt)}
          </p>
          <p className="text-xs text-muted-foreground">
            {row.orderNumber
              ? `Order ${formatOrderNumber(row.orderNumber)}`
              : (row.admin ?? "System")}
            {row.note ? ` · ${row.note}` : ""}
          </p>
        </div>
      )}
    />
  );
}
