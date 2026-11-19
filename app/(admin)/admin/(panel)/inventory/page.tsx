import { Download, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ImportDialog } from "@/components/admin/inventory/import-dialog";
import { InventoryTable } from "@/components/admin/inventory/inventory-table";
import { LedgerTable } from "@/components/admin/inventory/ledger-table";
import { REASON_LABEL } from "@/components/admin/inventory/reasons";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminPagination } from "@/components/admin/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import type { InventoryAdjustmentReason } from "@/lib/generated/prisma/enums";
import {
  listAdjustments,
  listInventory,
  type InventoryFilters,
} from "@/lib/services/admin-inventory";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Inventory" };

async function loadStock(filters: InventoryFilters) {
  await requireAdmin();
  return listInventory(filters);
}

async function loadLedger(reason: InventoryAdjustmentReason | undefined, page: number) {
  await requireAdmin();
  return listAdjustments({ reason, page, pageSize: 50 });
}

export default async function InventoryPage({ searchParams }: PageProps<"/admin/inventory">) {
  await requireAdminPage();
  const params = await searchParams;
  const text = (key: string) =>
    typeof params[key] === "string" ? (params[key] as string).slice(0, 100) : "";
  const view = text("view") === "history" ? "history" : "stock";
  const page = Math.max(1, Number(text("page")) || 1);

  const tabs = (
    <nav aria-label="Inventory views" className="flex gap-1 border-b border-border">
      {(
        [
          ["stock", "Stock levels", "/admin/inventory"],
          ["history", "History", "/admin/inventory?view=history"],
        ] as const
      ).map(([value, label, href]) => (
        <Link
          key={value}
          href={href}
          aria-current={view === value ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex h-10 items-center border-b-2 px-3 text-sm",
            view === value
              ? "border-foreground font-medium"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );

  const header = (
    <AdminPageHeader
      title="Inventory"
      description="Every variant's stock. Changes are recorded with a reason; stock can't go below zero or below units held by open checkouts."
      actions={
        <>
          <Button asChild variant="outline" size="sm">
            <a href="/api/admin/inventory/export" download>
              <Download aria-hidden="true" data-icon="inline-start" /> Export CSV
            </a>
          </Button>
          <ImportDialog />
        </>
      }
    />
  );

  if (view === "history") {
    const reasonParam = text("reason");
    const reason = (Object.keys(REASON_LABEL) as InventoryAdjustmentReason[]).find(
      (value) => value === reasonParam,
    );
    const ledger = await loadLedger(reason, page);
    return (
      <div className="space-y-4">
        {header}
        {tabs}
        <form method="get" className="flex gap-2">
          <input type="hidden" name="view" value="history" />
          <label htmlFor="ledger-reason" className="sr-only">
            Reason
          </label>
          <select
            id="ledger-reason"
            name="reason"
            defaultValue={reason ?? ""}
            className="h-10 border border-input bg-card px-2 text-sm"
          >
            <option value="">All reasons</option>
            {Object.entries(REASON_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <Button type="submit" variant="outline" className="h-10">
            Filter
          </Button>
        </form>
        <LedgerTable rows={ledger.rows} />
        <AdminPagination
          page={ledger.page}
          pageCount={ledger.pageCount}
          total={ledger.total}
          pageSize={ledger.pageSize}
          pathname="/admin/inventory"
          searchParams={params}
        />
      </div>
    );
  }

  const stock = (["low", "out", "in"] as const).find((value) => value === text("stock")) ?? "";
  const filters: InventoryFilters = {
    q: text("q"),
    stock,
    includeInactive: text("inactive") === "1",
    page,
    pageSize: 50,
  };
  const data = await loadStock(filters);

  return (
    <div className="space-y-4">
      {header}
      {tabs}
      <form method="get" role="search" className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="inventory-q" className="sr-only">
          Search
        </label>
        <Input
          id="inventory-q"
          name="q"
          defaultValue={filters.q}
          placeholder="SKU, product, or colour"
          className="bg-card sm:max-w-xs"
        />
        <label htmlFor="inventory-stock" className="sr-only">
          Stock level
        </label>
        <select
          id="inventory-stock"
          name="stock"
          defaultValue={stock}
          className="h-10 border border-input bg-card px-2 text-sm"
        >
          <option value="">All stock levels</option>
          <option value="low">Low stock</option>
          <option value="out">Sold out</option>
          <option value="in">Healthy</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="inactive"
            value="1"
            defaultChecked={filters.includeInactive}
            className="size-4 accent-[var(--foreground)]"
          />
          Include archived &amp; inactive
        </label>
        <Button type="submit" variant="outline" className="h-10">
          <Search aria-hidden="true" data-icon="inline-start" /> Filter
        </Button>
      </form>
      <InventoryTable
        rows={data.rows}
        filtered={Boolean(filters.q || stock || filters.includeInactive)}
      />
      <AdminPagination
        page={data.page}
        pageCount={data.pageCount}
        total={data.total}
        pageSize={data.pageSize}
        pathname="/admin/inventory"
        searchParams={params}
      />
    </div>
  );
}
