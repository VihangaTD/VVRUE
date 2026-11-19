import {
  AlertTriangle,
  CircleDollarSign,
  Package,
  PackageCheck,
  Receipt,
  ShoppingBag,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LowStockTable, RecentOrdersTable } from "@/components/admin/dashboard/dashboard-tables";
import { KpiCard } from "@/components/admin/dashboard/kpi-card";
import { LazySalesChart as SalesChart } from "@/components/admin/lazy-charts";
import { AdminPageHeader } from "@/components/admin/page-header";
import { getDashboardData } from "@/lib/admin/dashboard";
import { isPeriodKey, PERIODS, type PeriodKey } from "@/lib/admin/periods";
import { requireAdminPage } from "@/lib/auth/guards";
import { formatPrice } from "@/lib/format/currency";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

function PeriodTabs({ current }: { current: PeriodKey }) {
  return (
    <nav aria-label="Reporting period" className="inline-flex border border-border bg-card p-0.5">
      {(Object.keys(PERIODS) as PeriodKey[]).map((key) => (
        <Link
          key={key}
          href={key === "30d" ? "/admin/dashboard" : `/admin/dashboard?period=${key}`}
          aria-current={key === current ? "page" : undefined}
          className={cn(
            "inline-flex h-8 min-w-12 items-center justify-center px-3 text-xs font-medium transition-colors",
            key === current
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {key}
        </Link>
      ))}
    </nav>
  );
}

export default async function AdminDashboardPage({ searchParams }: PageProps<"/admin/dashboard">) {
  await requireAdminPage();
  const params = await searchParams;
  const period: PeriodKey = isPeriodKey(params.period) ? params.period : "30d";
  const data = await getDashboardData(period);
  const money = (amount: number) => formatPrice(amount, data.currency);
  const { kpis } = data;
  const hasSales = data.series.some((point) => point.orders > 0);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Dashboard"
        description={`Paid orders in the last ${PERIODS[period].label}, compared with the ${PERIODS[period].label} before. ${data.currency} only, UTC.`}
        actions={<PeriodTabs current={period} />}
      />

      {data.demoMode ? (
        <p
          role="note"
          className="border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning"
        >
          Demo mode: these figures come from the seeded demonstration orders in your database.
        </p>
      ) : null}

      <section
        aria-label="Key figures"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6"
      >
        <KpiCard
          label="Paid revenue"
          icon={CircleDollarSign}
          value={money(kpis.revenue.value)}
          change={kpis.revenue.change}
          hint={
            kpis.revenue.refunded > 0 ? `after ${money(kpis.revenue.refunded)} refunds` : undefined
          }
        />
        <KpiCard
          label="Orders"
          icon={Receipt}
          value={String(kpis.orders.value)}
          change={kpis.orders.change}
        />
        <KpiCard
          label="Average order value"
          icon={ShoppingBag}
          value={kpis.orders.value > 0 ? money(kpis.averageOrderValue.value) : "—"}
          change={kpis.orders.value > 0 ? kpis.averageOrderValue.change : undefined}
          hint={kpis.orders.value > 0 ? undefined : "no paid orders yet"}
        />
        <KpiCard
          label="Units sold"
          icon={Package}
          value={String(kpis.units.value)}
          change={kpis.units.change}
        />
        <KpiCard
          label="Low-stock variants"
          icon={AlertTriangle}
          value={String(kpis.lowStock.value)}
          hint="right now"
          tone={kpis.lowStock.value > 0 ? "warning" : "default"}
        />
        <KpiCard
          label="Pending fulfilment"
          icon={PackageCheck}
          value={String(kpis.pendingFulfillment.value)}
          hint="paid, not shipped"
          tone={kpis.pendingFulfillment.value > 0 ? "warning" : "default"}
        />
      </section>

      <section aria-labelledby="sales-title" className="border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="sales-title" className="text-sm font-medium">
            Sales
          </h2>
          <p className="text-xs text-muted-foreground">
            Paid revenue per {data.range.bucket === "month" ? "month" : "day"}
          </p>
        </div>
        {hasSales ? (
          <SalesChart
            series={data.series}
            currency={data.currency}
            monthly={data.range.bucket === "month"}
          />
        ) : (
          <div className="grid h-64 place-items-center border border-dashed border-border text-center">
            <div className="max-w-sm space-y-1 px-4">
              <p className="text-sm font-medium">No paid orders in this period</p>
              <p className="text-xs text-muted-foreground">
                {data.hasAnyOrders
                  ? "Try a longer period, or check pending orders below."
                  : "Sales will chart here once customers start paying for orders."}
              </p>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section aria-labelledby="recent-title" className="min-w-0 space-y-3">
          <h2 id="recent-title" className="text-sm font-medium">
            Recent orders
          </h2>
          <RecentOrdersTable orders={data.recentOrders} />
        </section>
        <section aria-labelledby="low-stock-title" className="min-w-0 space-y-3">
          <h2 id="low-stock-title" className="text-sm font-medium">
            Low stock
          </h2>
          <LowStockTable rows={data.lowStock} />
        </section>
      </div>
    </div>
  );
}
