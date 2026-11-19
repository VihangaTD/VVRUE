import { Download, Search, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { OrderTable, type SortLinks } from "@/components/admin/orders/order-table";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminPagination } from "@/components/admin/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import {
  FULFILLMENT_STATUS_META,
  ORDER_STAGE_META,
  PAYMENT_STATUS_META,
} from "@/lib/format/order-status";
import { listOrdersForAdmin, ORDER_EXPORT_LIMIT } from "@/lib/services/admin-orders";
import {
  hasActiveFilters,
  ORDER_SORTS,
  parseOrderFilters,
  type AdminOrderFilters,
} from "@/lib/validations/admin-orders";

export const metadata: Metadata = { title: "Orders" };

async function load(filters: AdminOrderFilters) {
  await requireAdmin();
  return listOrdersForAdmin(filters);
}

type Params = Record<string, string | string[] | undefined>;

function query(params: Params, changes: Record<string, string | null>) {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string" && value) next.set(key, value);
  }
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) next.delete(key);
    else next.set(key, value);
  }
  const text = next.toString();
  return text ? `?${text}` : "";
}

const selectClass = "h-10 min-w-0 border border-input bg-card px-2 text-sm";

export default async function OrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  await requireAdminPage();
  const params = await searchParams;
  const filters = parseOrderFilters(params);
  const data = await load(filters);
  const filtered = hasActiveFilters(filters);

  const sort = Object.fromEntries(
    ORDER_SORTS.map((key) => {
      const active = filters.sort === key;
      const dir = active && filters.dir === "desc" ? "asc" : "desc";
      return [
        key,
        {
          href: `/admin/orders${query(params, { sort: key, dir, page: null })}`,
          direction: active ? filters.dir : null,
        },
      ];
    }),
  ) as SortLinks;
  const exportHref = `/api/admin/orders/export${query(params, { page: null })}`;

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Orders"
        description="Every checkout, its payment, and its journey to the customer. Payment states come only from verified provider results."
        actions={
          <Button asChild variant="outline" size="sm">
            <a href={exportHref} download>
              <Download aria-hidden="true" data-icon="inline-start" /> Export CSV
            </a>
          </Button>
        }
      />

      <form method="get" role="search" aria-label="Filter orders" className="space-y-2">
        <input type="hidden" name="sort" value={filters.sort} />
        <input type="hidden" name="dir" value={filters.dir} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="orders-q" className="sr-only">
            Search orders
          </label>
          <Input
            id="orders-q"
            name="q"
            defaultValue={filters.q}
            placeholder="Order number, email, name, phone, tracking or payment id"
            className="bg-card sm:max-w-md"
          />
          <Button type="submit" variant="outline" className="h-10">
            <Search aria-hidden="true" data-icon="inline-start" /> Search
          </Button>
          {filtered ? (
            <Button asChild variant="ghost" className="h-10">
              <Link href="/admin/orders">
                <X aria-hidden="true" data-icon="inline-start" /> Clear
              </Link>
            </Button>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <label className="sr-only" htmlFor="orders-stage">
            Stage
          </label>
          <select
            id="orders-stage"
            name="stage"
            defaultValue={filters.stage ?? ""}
            className={selectClass}
          >
            <option value="">All stages</option>
            {Object.entries(ORDER_STAGE_META).map(([value, meta]) => (
              <option key={value} value={value}>
                {meta.label}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="orders-payment">
            Payment status
          </label>
          <select
            id="orders-payment"
            name="payment"
            defaultValue={filters.payment ?? ""}
            className={selectClass}
          >
            <option value="">All payment statuses</option>
            {Object.entries(PAYMENT_STATUS_META).map(([value, meta]) => (
              <option key={value} value={value}>
                {meta.label}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="orders-fulfillment">
            Fulfillment status
          </label>
          <select
            id="orders-fulfillment"
            name="fulfillment"
            defaultValue={filters.fulfillment ?? ""}
            className={selectClass}
          >
            <option value="">All fulfilment statuses</option>
            {Object.entries(FULFILLMENT_STATUS_META).map(([value, meta]) => (
              <option key={value} value={value}>
                {meta.label}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="orders-provider">
            Payment method
          </label>
          <select
            id="orders-provider"
            name="provider"
            defaultValue={filters.provider ?? ""}
            className={selectClass}
          >
            <option value="">All payment methods</option>
            <option value="STRIPE">Card (Stripe)</option>
            <option value="PAYPAL">PayPal</option>
          </select>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">From</span>
            <input
              type="date"
              name="from"
              defaultValue={filters.from}
              className={`${selectClass} flex-1`}
              aria-label="Placed from"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">To</span>
            <input
              type="date"
              name="to"
              defaultValue={filters.to}
              className={`${selectClass} flex-1`}
              aria-label="Placed to"
            />
          </label>
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="attention"
              value="1"
              defaultChecked={filters.attention}
              className="size-4 accent-[var(--foreground)]"
            />
            Needs attention
          </label>
          <Button type="submit" variant="outline" className="col-span-2 h-10 sm:col-span-1">
            Apply filters
          </Button>
        </div>
      </form>

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {data.total === 1 ? "1 order" : `${data.total.toLocaleString("en-US")} orders`}
        {filtered ? " match" : ""}
        {data.total > ORDER_EXPORT_LIMIT
          ? ` · exports include the first ${ORDER_EXPORT_LIMIT.toLocaleString("en-US")}`
          : ""}
      </p>
      <OrderTable rows={data.items} filtered={filtered} sort={sort} />
      <AdminPagination
        page={data.page}
        pageCount={data.pageCount}
        total={data.total}
        pageSize={data.pageSize}
        pathname="/admin/orders"
        searchParams={params}
      />
    </div>
  );
}
