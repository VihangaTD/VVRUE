"use client";

import { Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import {
  deleteCampaignAction,
  deleteDiscountCodeAction,
  setCampaignActiveAction,
  setDiscountActiveAction,
} from "@/lib/actions/admin-discounts";
import { formatDate } from "@/lib/format/date";
import { formatPrice } from "@/lib/format/currency";
import type { CampaignRow, DiscountCodeRow } from "@/lib/services/admin-promotions";
import { cn } from "@/lib/utils";
import type { PromotionState } from "@/lib/validations/discounts";

const STATE_LABEL: Record<PromotionState, string> = {
  active: "Active",
  scheduled: "Scheduled",
  expired: "Expired",
  disabled: "Disabled",
  "used-up": "Limit reached",
};

const STATE_STYLE: Record<PromotionState, string> = {
  active: "border-success/30 bg-success/10 text-success",
  scheduled: "border-highlight/40 text-highlight",
  expired: "border-border text-muted-foreground",
  disabled: "border-border text-muted-foreground",
  "used-up": "border-border text-muted-foreground",
};

export function StateBadge({ state }: { state: PromotionState }) {
  return (
    <span className={cn("inline-flex border px-1.5 py-0.5 text-[0.8125rem]", STATE_STYLE[state])}>
      {STATE_LABEL[state]}
    </span>
  );
}

function windowText(startsAt: string | null, endsAt: string | null) {
  if (!startsAt && !endsAt) return "No end date";
  const from = startsAt ? formatDate(new Date(startsAt)) : "Now";
  return endsAt ? `${from} – ${formatDate(new Date(endsAt))}` : `From ${from}`;
}

function ActiveToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <label className="flex cursor-pointer items-center gap-2 text-xs">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={busy}
        aria-label={label}
        onChange={async (event) => {
          setBusy(true);
          await onChange(event.target.checked);
          setBusy(false);
        }}
        className="size-4 accent-[var(--foreground)]"
      />
      Enabled
    </label>
  );
}

export function DiscountCodeList({
  rows,
  currency,
}: {
  rows: DiscountCodeRow[];
  currency: string;
}) {
  const router = useRouter();
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No discount codes yet"
        description="Create codes for percentage or fixed amounts off, free shipping, or specific products and collections."
      />
    );
  }
  return (
    <ul className="divide-y divide-border border border-border bg-card" aria-label="Discount codes">
      {rows.map((row) => {
        const value =
          row.type === "PERCENTAGE"
            ? `${row.value}% off`
            : row.type === "FIXED_AMOUNT"
              ? `${formatPrice(row.value, row.currency ?? currency)} off`
              : "Free shipping";
        const scope =
          row.appliesTo === "ORDER"
            ? "whole order"
            : `${row.targetCount} ${row.appliesTo === "PRODUCTS" ? "product" : "collection"}${row.targetCount === 1 ? "" : "s"}`;
        return (
          <li key={row.id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/admin/discounts/codes/${row.id}`}
                  className="font-mono font-medium underline-offset-4 hover:underline"
                >
                  {row.code}
                </Link>
                <StateBadge state={row.state} />
                {row.firstOrderOnly ? (
                  <span className="border border-border px-1 text-[0.75rem]">First order</span>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">
                {value} · {scope}
                {row.minimumSubtotal ? ` · min ${formatPrice(row.minimumSubtotal, currency)}` : ""}
                {row.maxDiscountAmount
                  ? ` · max ${formatPrice(row.maxDiscountAmount, currency)}`
                  : ""}
                {row.excludeSaleItems ? " · excludes sale items" : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                Used {row.usageCount}
                {row.usageLimit ? ` of ${row.usageLimit}` : ""} ·{" "}
                {windowText(row.startsAt, row.endsAt)}
              </p>
            </div>
            <ActiveToggle
              label={`Enable ${row.code}`}
              checked={row.isActive}
              onChange={async (isActive) => {
                const result = await setDiscountActiveAction({ id: row.id, isActive });
                if (!result.ok) return void toast.error(result.error);
                toast.success(`${row.code} ${isActive ? "enabled" : "disabled"}`);
                router.refresh();
              }}
            />
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/discounts/codes/${row.id}`}>
                <Pencil aria-hidden="true" data-icon="inline-start" /> Edit
              </Link>
            </Button>
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="icon-sm" aria-label={`Delete ${row.code}`}>
                  <Trash2 aria-hidden="true" />
                </Button>
              }
              title={`Delete ${row.code}?`}
              description={
                row.usageCount > 0
                  ? "It has been used on orders, so it can't be deleted. Disable it instead."
                  : "Shoppers can no longer use it. This can't be undone."
              }
              confirmLabel="Delete"
              destructive
              onConfirm={async () => {
                const result = await deleteDiscountCodeAction({ id: row.id });
                if (!result.ok) {
                  toast.error(result.error);
                  return false;
                }
                toast.success(`${row.code} deleted`);
                router.refresh();
              }}
            />
          </li>
        );
      })}
    </ul>
  );
}

export function CampaignList({ rows, currency }: { rows: CampaignRow[]; currency: string }) {
  const router = useRouter();
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No automatic sales yet"
        description="Sales reduce prices automatically, with the original price struck through. No code needed."
      />
    );
  }
  return (
    <ul
      className="divide-y divide-border border border-border bg-card"
      aria-label="Automatic sales"
    >
      {rows.map((row) => {
        const value =
          row.type === "PERCENTAGE"
            ? `${row.value}% off`
            : `${formatPrice(row.value, currency)} off each`;
        const scope =
          row.appliesTo === "ALL"
            ? "every product"
            : row.appliesTo === "COLLECTIONS"
              ? `${row.collectionCount} collection${row.collectionCount === 1 ? "" : "s"} (${row.productCount} products)`
              : `${row.productCount} product${row.productCount === 1 ? "" : "s"}`;
        return (
          <li key={row.id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="flex flex-wrap items-center gap-2">
                {row.productSale ? (
                  <span className="font-medium">{row.name}</span>
                ) : (
                  <Link
                    href={`/admin/discounts/sales/${row.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {row.name}
                  </Link>
                )}
                <StateBadge state={row.state} />
                <span className="font-mono text-[0.75rem] text-muted-foreground">
                  priority {row.priority}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {value} · {scope} · {windowText(row.startsAt, row.endsAt)}
              </p>
            </div>
            {row.productSale ? (
              <Button asChild variant="outline" size="sm">
                <Link href={`/admin/products/${row.productSale.id}/edit`}>
                  Edit in product ({row.productSale.name})
                </Link>
              </Button>
            ) : (
              <>
                <ActiveToggle
                  label={`Enable ${row.name}`}
                  checked={row.isActive}
                  onChange={async (isActive) => {
                    const result = await setCampaignActiveAction({ id: row.id, isActive });
                    if (!result.ok) return void toast.error(result.error);
                    toast.success(`${row.name} ${isActive ? "enabled" : "disabled"}`);
                    router.refresh();
                  }}
                />
                <Button asChild variant="outline" size="sm">
                  <Link href={`/admin/discounts/sales/${row.id}`}>
                    <Pencil aria-hidden="true" data-icon="inline-start" /> Edit
                  </Link>
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${row.name}`}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  }
                  title={`Delete ${row.name}?`}
                  description="Prices go back to normal straight away. Past orders keep the prices they were sold at."
                  confirmLabel="Delete"
                  destructive
                  onConfirm={async () => {
                    const result = await deleteCampaignAction({ id: row.id });
                    if (!result.ok) {
                      toast.error(result.error);
                      return false;
                    }
                    toast.success(`${row.name} deleted`);
                    router.refresh();
                  }}
                />
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
