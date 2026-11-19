"use client";

import { History, Loader2, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { DataTable, type AdminColumn } from "@/components/admin/data-table";
import { REASON_LABEL } from "@/components/admin/inventory/reasons";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  adjustStockAction,
  listAdjustmentsAction,
  updateThresholdAction,
} from "@/lib/actions/admin-inventory";
import { formatDateTime } from "@/lib/format/date";
import { formatOrderNumber } from "@/lib/format/order-status";
import { ADJUSTMENT_REASONS, stockAdjustmentSchema } from "@/lib/validations/product";
import { cn } from "@/lib/utils";

export type InventoryTableRow = {
  id: string;
  sku: string;
  color: string;
  colorHex: string | null;
  size: string;
  stock: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  isActive: boolean;
  productId: string;
  productName: string;
  productStatus: "DRAFT" | "PUBLISHED" | "ARCHIVED";
};

function Available({ row }: { row: InventoryTableRow }) {
  const tone =
    row.available <= 0
      ? "text-destructive"
      : row.available <= row.lowStockThreshold
        ? "text-highlight"
        : "";
  return (
    <span className={cn("font-mono tabular-nums", tone)}>
      {row.available}
      {row.available <= 0 ? (
        <span className="ml-1 text-[0.8125rem]">sold out</span>
      ) : row.available <= row.lowStockThreshold ? (
        <span className="ml-1 text-[0.8125rem]">low</span>
      ) : null}
    </span>
  );
}

function ThresholdInput({ row }: { row: InventoryTableRow }) {
  const router = useRouter();
  const [value, setValue] = useState(String(row.lowStockThreshold));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const next = Number(value);
    if (!Number.isInteger(next) || next < 0 || next > 10_000) {
      toast.error("Threshold must be a whole number from 0 to 10000.");
      setValue(String(row.lowStockThreshold));
      return;
    }
    if (next === row.lowStockThreshold) return;
    setSaving(true);
    const result = await updateThresholdAction({ variantId: row.id, threshold: next });
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      setValue(String(row.lowStockThreshold));
      return;
    }
    toast.success(`${row.sku}: low-stock alert at ${next}`);
    router.refresh();
  };
  return (
    <Input
      type="number"
      min={0}
      max={10000}
      value={value}
      disabled={saving}
      onChange={(event) => setValue(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      aria-label={`Low-stock threshold for ${row.sku}`}
      className="h-8 w-20 bg-background font-mono text-sm"
    />
  );
}

function AdjustDialog({ row, onClose }: { row: InventoryTableRow | null; onClose: () => void }) {
  const router = useRouter();
  const ids = useId();
  const [mode, setMode] = useState<"add" | "remove" | "set">("add");
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState<(typeof ADJUSTMENT_REASONS)[number]>("RESTOCK");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [lastRow, setLastRow] = useState(row);
  if (row !== lastRow) {
    setLastRow(row);
    setMode("add");
    setQuantity("");
    setReason("RESTOCK");
    setNote("");
    setErrors({});
  }

  if (!row) return null;
  const amount = Number(quantity);
  const next =
    !quantity || !Number.isFinite(amount)
      ? null
      : mode === "add"
        ? row.stock + amount
        : mode === "remove"
          ? row.stock - amount
          : amount;

  const submit = async () => {
    const parsed = stockAdjustmentSchema.safeParse({
      variantId: row.id,
      mode,
      quantity: quantity === "" ? Number.NaN : Number(quantity),
      reason,
      note: note.trim() || undefined,
    });
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(
          parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
        ),
      );
      return;
    }
    setErrors({});
    setSaving(true);
    const result = await adjustStockAction(parsed.data);
    setSaving(false);
    if (!result.ok) {
      setErrors(result.fieldErrors ?? { form: result.error });
      return;
    }
    toast.success(`${result.data.sku}: ${result.data.before} → ${result.data.after}`);
    onClose();
    router.refresh();
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust stock</DialogTitle>
          <DialogDescription>
            {row.productName} · {row.color} / {row.size} ·{" "}
            <span className="font-mono">{row.sku}</span>
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-3 gap-2 border border-border p-3 text-center text-xs">
          <div>
            <dt className="text-muted-foreground">On hand</dt>
            <dd className="font-mono text-lg">{row.stock}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Held by checkouts</dt>
            <dd className="font-mono text-lg">{row.reserved}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">After change</dt>
            <dd
              className={cn(
                "font-mono text-lg",
                next !== null && (next < 0 || next < row.reserved) && "text-destructive",
              )}
            >
              {next ?? "—"}
            </dd>
          </div>
        </dl>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset className="flex gap-1" aria-label="Change type">
            {(["add", "remove", "set"] as const).map((value) => (
              <label key={value} className="flex-1 cursor-pointer">
                <input
                  type="radio"
                  name="mode"
                  value={value}
                  checked={mode === value}
                  onChange={() => setMode(value)}
                  className="peer sr-only"
                />
                <span className="block border border-input py-2 text-center text-sm peer-checked:border-foreground peer-checked:bg-foreground peer-checked:text-background peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                  {value === "add" ? "Add" : value === "remove" ? "Remove" : "Set to"}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="space-y-1">
            <label htmlFor={`${ids}-qty`} className="block text-xs font-medium">
              {mode === "set" ? "New on-hand count" : "Quantity"}
            </label>
            <Input
              id={`${ids}-qty`}
              type="number"
              inputMode="numeric"
              min={0}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              aria-invalid={errors.quantity ? true : undefined}
              autoFocus
            />
            {errors.quantity ? <p className="text-xs text-destructive">{errors.quantity}</p> : null}
          </div>
          <div className="space-y-1">
            <label htmlFor={`${ids}-reason`} className="block text-xs font-medium">
              Reason
            </label>
            <select
              id={`${ids}-reason`}
              value={reason}
              onChange={(event) => setReason(event.target.value as typeof reason)}
              className="h-10 w-full border border-input bg-card px-3 text-sm"
            >
              {ADJUSTMENT_REASONS.map((value) => (
                <option key={value} value={value}>
                  {REASON_LABEL[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${ids}-note`} className="block text-xs font-medium">
              Note {reason === "DAMAGE" || reason === "CORRECTION" ? "" : "(optional)"}
            </label>
            <Textarea
              id={`${ids}-note`}
              rows={2}
              maxLength={300}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. Delivery from mill #42, recount after stocktake"
              aria-invalid={errors.note ? true : undefined}
            />
            {errors.note ? <p className="text-xs text-destructive">{errors.note}</p> : null}
          </div>
          {errors.form ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.form}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              Save adjustment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type HistoryRows = Extract<
  Awaited<ReturnType<typeof listAdjustmentsAction>>,
  { ok: true }
>["data"]["rows"];

function HistorySheet({ row, onClose }: { row: InventoryTableRow | null; onClose: () => void }) {
  const [state, setState] = useState<{
    id: string;
    rows: HistoryRows;
    page: number;
    pageCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!row) return;
    let cancelled = false;
    void listAdjustmentsAction({ variantId: row.id, page: 1 }).then((result) => {
      if (cancelled || !result.ok) return;
      setState({ id: row.id, rows: result.data.rows, page: 1, pageCount: result.data.pageCount });
    });
    return () => {
      cancelled = true;
    };
  }, [row]);

  const current = state && row && state.id === row.id ? state : null;

  return (
    <Sheet open={row !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader className="px-4">
          <SheetTitle className="text-base">Stock history</SheetTitle>
          <SheetDescription className="text-xs">
            {row ? (
              <>
                {row.productName} · {row.color} / {row.size} ·{" "}
                <span className="font-mono">{row.sku}</span>
              </>
            ) : null}
          </SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {!current ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : current.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No stock changes recorded yet.</p>
          ) : (
            <ol
              className="divide-y divide-border border-y border-border"
              aria-label="Stock changes"
            >
              {current.rows.map((entry) => (
                <li key={entry.id} className="space-y-0.5 py-2.5 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium">{REASON_LABEL[entry.reason]}</span>
                    <span
                      className={cn(
                        "font-mono",
                        entry.delta > 0 ? "text-success" : "text-destructive",
                      )}
                    >
                      {entry.delta > 0 ? "+" : ""}
                      {entry.delta} → {entry.stockAfter}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(entry.createdAt)}
                    {entry.orderNumber ? ` · order ${formatOrderNumber(entry.orderNumber)}` : ""}
                    {entry.admin ? ` · ${entry.admin}` : ""}
                  </p>
                  {entry.note ? <p className="text-xs">{entry.note}</p> : null}
                </li>
              ))}
            </ol>
          )}
          {current && current.page < current.pageCount ? (
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={loading}
              onClick={async () => {
                if (!row) return;
                setLoading(true);
                const result = await listAdjustmentsAction({
                  variantId: row.id,
                  page: current.page + 1,
                });
                setLoading(false);
                if (result.ok) {
                  setState({
                    id: row.id,
                    rows: [...current.rows, ...result.data.rows],
                    page: current.page + 1,
                    pageCount: result.data.pageCount,
                  });
                }
              }}
            >
              Load older
            </Button>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** All variants with on-hand, held, and available stock; adjust, thresholds, history. */
export function InventoryTable({
  rows,
  filtered,
}: {
  rows: InventoryTableRow[];
  filtered: boolean;
}) {
  const [adjusting, setAdjusting] = useState<InventoryTableRow | null>(null);
  const [history, setHistory] = useState<InventoryTableRow | null>(null);

  const columns: AdminColumn<InventoryTableRow>[] = [
    {
      id: "variant",
      header: "Variant",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <span
            className="size-4 shrink-0 border border-foreground/15"
            style={{ backgroundColor: row.original.colorHex ?? undefined }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <Link
              href={`/admin/products/${row.original.productId}/edit#variants`}
              className="block max-w-64 truncate font-medium hover:underline"
            >
              {row.original.productName}
            </Link>
            <p className="text-xs text-muted-foreground">
              {row.original.color} / {row.original.size}
              {!row.original.isActive ? " · inactive" : ""}
              {row.original.productStatus !== "PUBLISHED"
                ? ` · ${row.original.productStatus.toLowerCase()}`
                : ""}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "sku",
      header: "SKU",
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.sku}</span>,
    },
    {
      id: "stock",
      header: "On hand",
      cell: ({ row }) => <span className="font-mono tabular-nums">{row.original.stock}</span>,
    },
    {
      id: "held",
      header: "Held",
      cell: ({ row }) => (
        <span className="font-mono text-muted-foreground tabular-nums">
          {row.original.reserved}
        </span>
      ),
    },
    { id: "available", header: "Available", cell: ({ row }) => <Available row={row.original} /> },
    {
      id: "threshold",
      header: "Low at",
      cell: ({ row }) => (
        <ThresholdInput
          key={`${row.original.id}-${row.original.lowStockThreshold}`}
          row={row.original}
        />
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="outline"
            size="xs"
            onClick={() => setAdjusting(row.original)}
            aria-label={`Adjust stock for ${row.original.sku}`}
          >
            <SlidersHorizontal aria-hidden="true" data-icon="inline-start" /> Adjust
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setHistory(row.original)}
            aria-label={`Stock history for ${row.original.sku}`}
          >
            <History aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <DataTable
        caption="Inventory"
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        empty={
          <EmptyState
            title={filtered ? "No matching variants" : "No variants yet"}
            description={
              filtered
                ? "Try another filter or search."
                : "Variants appear once products are created."
            }
            className="py-10"
          />
        }
        mobileCard={(row) => (
          <div className="space-y-2 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium">{row.productName}</p>
                <p className="text-xs text-muted-foreground">
                  {row.color} / {row.size} · <span className="font-mono">{row.sku}</span>
                </p>
              </div>
              <Available row={row} />
            </div>
            <p className="text-xs text-muted-foreground">
              {row.stock} on hand · {row.reserved} held · low at {row.lowStockThreshold}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setAdjusting(row)}>
                <SlidersHorizontal aria-hidden="true" data-icon="inline-start" /> Adjust
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setHistory(row)}>
                <History aria-hidden="true" data-icon="inline-start" /> History
              </Button>
            </div>
          </div>
        )}
      />
      <AdjustDialog row={adjusting} onClose={() => setAdjusting(null)} />
      <HistorySheet row={history} onClose={() => setHistory(null)} />
    </>
  );
}
