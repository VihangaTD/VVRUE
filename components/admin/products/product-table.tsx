"use client";

import { Archive, ArchiveRestore, EyeOff, Loader2, Send, Star, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { DataTable, type AdminColumn } from "@/components/admin/data-table";
import { ProductActions } from "@/components/admin/products/product-actions";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { setProductFlagAction, setProductStatusAction } from "@/lib/actions/admin-products";
import { formatPrice } from "@/lib/format/currency";
import { thumbnailUrl } from "@/lib/media/rules";
import { cn } from "@/lib/utils";

export type ProductRow = {
  id: string;
  name: string;
  slug: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  category: string;
  basePrice: number;
  currency: string;
  flags: { featured: boolean; bestSeller: boolean; newArrival: boolean };
  variants: number;
  available: number;
  lowStock: number;
  imageCount: number;
  hasOrders: boolean;
  imageUrl: string | null;
  sale: "scheduled" | "live" | "ended" | null;
};

const STATUS_CLASS = {
  PUBLISHED: "border-success/30 bg-success/10 text-success",
  DRAFT: "border-border text-muted-foreground",
  ARCHIVED: "border-destructive/30 bg-destructive/10 text-destructive",
} as const;

function Status({ status }: { status: ProductRow["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex border px-1.5 py-0.5 text-[0.8125rem] font-medium whitespace-nowrap",
        STATUS_CLASS[status],
      )}
    >
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

function Thumb({ url }: { url: string | null }) {
  return (
    <div className="size-10 shrink-0 overflow-hidden bg-muted">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- admin thumbnail
        <img
          src={thumbnailUrl(url, { width: 80, height: 80 })}
          alt=""
          className="size-full object-cover"
          loading="lazy"
        />
      ) : null}
    </div>
  );
}

function Badges({ row }: { row: ProductRow }) {
  return (
    <span className="flex flex-wrap gap-1 text-[0.75rem] text-muted-foreground">
      {row.flags.featured ? <span className="border border-border px-1">Featured</span> : null}
      {row.flags.bestSeller ? <span className="border border-border px-1">Best seller</span> : null}
      {row.sale ? (
        <span
          className={cn(
            "border px-1",
            row.sale === "live" ? "border-highlight/40 text-highlight" : "border-border",
          )}
        >
          Sale {row.sale}
        </span>
      ) : null}
    </span>
  );
}

/** Products table with row selection and bulk publish/unpublish/archive/restore/feature. */
export function ProductTable({ rows, filtered }: { rows: ProductRow[]; filtered: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const visibleSelected = rows.filter((row) => selected.has(row.id)).map((row) => row.id);
  // Restoring only applies to archived rows, so it never unpublishes a live product.
  const archivedSelected = rows
    .filter((row) => selected.has(row.id) && row.status === "ARCHIVED")
    .map((row) => row.id);
  const allSelected = rows.length > 0 && visibleSelected.length === rows.length;

  const toggle = (id: string) =>
    setSelected((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const runStatus = async (status: ProductRow["status"], label: string, ids = visibleSelected) => {
    setBusy(label);
    const result = await setProductStatusAction({ ids, status });
    setBusy(null);
    if (!result.ok) return void toast.error(result.error);
    const { updated, skipped } = result.data;
    toast.success(`${label}: ${updated.length} product${updated.length === 1 ? "" : "s"}`, {
      description: skipped.length
        ? `Skipped ${skipped.map((row) => `${row.name} (${row.reason})`).join(", ")}`
        : undefined,
    });
    setSelected(new Set());
    router.refresh();
  };

  const runFlag = async (value: boolean) => {
    setBusy("feature");
    const result = await setProductFlagAction({ ids: visibleSelected, flag: "isFeatured", value });
    setBusy(null);
    if (!result.ok) return void toast.error(result.error);
    toast.success(value ? "Marked featured" : "Removed from featured");
    setSelected(new Set());
    router.refresh();
  };

  const columns: AdminColumn<ProductRow>[] = [
    {
      id: "select",
      header: () => (
        <input
          type="checkbox"
          checked={allSelected}
          onChange={(event) =>
            setSelected(event.target.checked ? new Set(rows.map((row) => row.id)) : new Set())
          }
          aria-label="Select all products on this page"
          className="size-4 accent-[var(--foreground)]"
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          checked={selected.has(row.original.id)}
          onChange={() => toggle(row.original.id)}
          aria-label={`Select ${row.original.name}`}
          className="size-4 accent-[var(--foreground)]"
        />
      ),
    },
    {
      id: "product",
      header: "Product",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <Thumb url={row.original.imageUrl} />
          <div className="min-w-0 space-y-0.5">
            <Link
              href={`/admin/products/${row.original.id}/edit`}
              className="block max-w-72 truncate font-medium hover:underline"
            >
              {row.original.name}
            </Link>
            <p className="text-xs text-muted-foreground">{row.original.category}</p>
            <Badges row={row.original} />
          </div>
        </div>
      ),
    },
    { id: "status", header: "Status", cell: ({ row }) => <Status status={row.original.status} /> },
    {
      id: "price",
      header: "Price",
      cell: ({ row }) => (
        <span className="font-mono tabular-nums">
          {formatPrice(row.original.basePrice, row.original.currency)}
        </span>
      ),
    },
    {
      id: "stock",
      header: "Inventory",
      cell: ({ row }) => (
        <span className="text-xs whitespace-nowrap">
          <span
            className={cn(
              "font-mono tabular-nums",
              row.original.available === 0 && "text-destructive",
            )}
          >
            {row.original.available}
          </span>
          <span className="text-muted-foreground">
            {" "}
            in {row.original.variants} variant{row.original.variants === 1 ? "" : "s"}
          </span>
          {row.original.lowStock > 0 ? (
            <span className="block text-highlight">{row.original.lowStock} low</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => <ProductActions product={row.original} />,
    },
  ];

  return (
    <div className="space-y-2">
      {visibleSelected.length > 0 ? (
        <div
          className="sticky top-14 z-10 flex flex-wrap items-center gap-2 border border-foreground bg-card p-2"
          role="toolbar"
          aria-label="Bulk actions"
        >
          <span className="px-1 text-sm font-medium">{visibleSelected.length} selected</span>
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => runStatus("PUBLISHED", "Published")}
          >
            {busy === "Published" ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <Send aria-hidden="true" data-icon="inline-start" />
            )}
            Publish
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => runStatus("DRAFT", "Unpublished")}
          >
            <EyeOff aria-hidden="true" data-icon="inline-start" /> Unpublish
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => runStatus("ARCHIVED", "Archived")}
          >
            <Archive aria-hidden="true" data-icon="inline-start" /> Archive
          </Button>
          {archivedSelected.length > 0 ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => runStatus("DRAFT", "Restored", archivedSelected)}
            >
              <ArchiveRestore aria-hidden="true" data-icon="inline-start" /> Restore
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => runFlag(true)}
          >
            <Star aria-hidden="true" data-icon="inline-start" /> Feature
          </Button>
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => runFlag(false)}>
            Unfeature
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => setSelected(new Set())}
            aria-label="Clear selection"
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ) : null}
      <DataTable
        caption="Products"
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        empty={
          <EmptyState
            title={filtered ? "No matching products" : "No products yet"}
            description={
              filtered
                ? "Try another status, filter, or search term."
                : "Create your first product to start selling."
            }
            action={
              filtered ? undefined : (
                <Button asChild>
                  <Link href="/admin/products/new">New product</Link>
                </Button>
              )
            }
            className="py-10"
          />
        }
        mobileCard={(row) => (
          <div className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={selected.has(row.id)}
              onChange={() => toggle(row.id)}
              aria-label={`Select ${row.name}`}
              className="mt-3 size-5 shrink-0 accent-[var(--foreground)]"
            />
            <Thumb url={row.imageUrl} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <Link href={`/admin/products/${row.id}/edit`} className="truncate font-medium">
                  {row.name}
                </Link>
                <ProductActions product={row} />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Status status={row.status} />
                <span>{formatPrice(row.basePrice, row.currency)}</span>
                <span>· {row.available} available</span>
              </div>
              <Badges row={row} />
            </div>
          </div>
        )}
      />
    </div>
  );
}
