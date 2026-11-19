import { Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LazyRevenueChart } from "@/components/admin/lazy-charts";
import { AdminPageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { loadAnalytics, type AnalyticsData } from "@/lib/admin/analytics";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { formatPrice } from "@/lib/format/currency";
import { PROVIDER_LABEL } from "@/lib/format/payment-state";
import { cn } from "@/lib/utils";
import {
  ANALYTICS_PRESETS,
  parseAnalyticsRange,
  type AnalyticsRange,
  type AnalyticsReport,
} from "@/lib/validations/analytics";

export const metadata: Metadata = { title: "Analytics" };

async function load(range: AnalyticsRange) {
  await requireAdmin();
  return loadAnalytics(range);
}

function Section({
  title,
  description,
  report,
  query,
  children,
}: {
  title: string;
  description?: string;
  report?: AnalyticsReport;
  query: string;
  children: React.ReactNode;
}) {
  const id = `analytics-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="space-y-3 border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 id={id} className="text-sm font-semibold">
            {title}
          </h2>
          {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {report ? (
          <Button asChild variant="ghost" size="sm">
            <a href={`/api/admin/analytics/export?report=${report}&${query}`} download>
              <Download aria-hidden="true" data-icon="inline-start" /> CSV
              <span className="sr-only"> of {title}</span>
            </a>
          </Button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Table({
  caption,
  head,
  rows,
  empty,
}: {
  caption: string;
  head: string[];
  rows: Array<Array<React.ReactNode>>;
  empty: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            {head.map((label, index) => (
              <th
                key={label}
                scope="col"
                className={cn("py-2 pr-3 font-medium", index > 0 && "text-right")}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-border last:border-0">
              {row.map((cell, index) => (
                <td
                  key={index}
                  className={cn("py-2 pr-3", index > 0 && "text-right font-mono tabular-nums")}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border border-border bg-card p-4">
      <dt className="eyebrow text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-mono text-2xl tabular-nums">{value}</dd>
      {hint ? <dd className="mt-1 text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

function methodLabel(row: AnalyticsData["payments"][number]) {
  const provider = PROVIDER_LABEL[row.provider as keyof typeof PROVIDER_LABEL] ?? row.provider;
  return row.method && row.method !== "paypal" ? `${provider} · ${row.method}` : provider;
}

export default async function AnalyticsPage({ searchParams }: PageProps<"/admin/analytics">) {
  await requireAdminPage();
  const params = await searchParams;
  const range = parseAnalyticsRange(params);
  const data = await load(range);
  const money = (amount: number) => formatPrice(amount, data.currency);
  const query = `from=${range.from}&to=${range.to}`;
  const { summary } = data;
  const percent = (part: number, whole: number) =>
    whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—";
  const paymentTotal = data.payments.reduce((sum, row) => sum + row.amount, 0);

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Analytics"
        description={`Paid orders only (verified by Stripe or PayPal), by payment date in UTC, in ${data.currency}. Unpaid checkouts never count; refunds are subtracted.`}
        actions={
          <Button asChild variant="outline" size="sm">
            <a href={`/api/admin/analytics/export?report=summary&${query}`} download>
              <Download aria-hidden="true" data-icon="inline-start" /> Export summary
            </a>
          </Button>
        }
      />

      <div className="space-y-2">
        <nav aria-label="Date presets" className="flex flex-wrap gap-1">
          {Object.entries(ANALYTICS_PRESETS).map(([key, preset]) => (
            <Link
              key={key}
              href={`/admin/analytics?preset=${key}`}
              aria-current={range.preset === key ? "page" : undefined}
              className={cn(
                "inline-flex h-9 items-center border px-3 text-sm",
                range.preset === key
                  ? "border-foreground bg-card font-medium"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {preset.label}
            </Link>
          ))}
        </nav>
        <form
          method="get"
          aria-label="Custom date range"
          className="flex flex-wrap items-end gap-2"
        >
          <label className="space-y-1 text-sm">
            <span className="block text-xs text-muted-foreground">From</span>
            <input
              type="date"
              name="from"
              defaultValue={range.from}
              className="h-10 border border-input bg-card px-2"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="block text-xs text-muted-foreground">To</span>
            <input
              type="date"
              name="to"
              defaultValue={range.to}
              className="h-10 border border-input bg-card px-2"
            />
          </label>
          <Button type="submit" variant="outline" className="h-10">
            Apply
          </Button>
        </form>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Key figures">
        <Kpi
          label="Net revenue"
          value={money(summary.net)}
          hint={`${money(summary.gross)} gross − ${money(summary.refunded)} refunded`}
        />
        <Kpi label="Paid orders" value={summary.orders.toLocaleString("en-US")} />
        <Kpi
          label="Average order value"
          value={money(summary.averageOrderValue)}
          hint="Before refunds"
        />
        <Kpi label="Units sold" value={summary.units.toLocaleString("en-US")} />
        <Kpi
          label="Refunds issued"
          value={money(summary.refundsIssued)}
          hint="Completed in this period, any order"
        />
        <Kpi
          label="Returning customers"
          value={`${summary.customers.returning} of ${summary.customers.buyers}`}
          hint={`${percent(summary.customers.returning, summary.customers.buyers)} had paid before (matched by email)`}
        />
        <Kpi label="Code discounts" value={money(summary.codeDiscounts)} />
        <Kpi
          label="Sale markdowns"
          value={money(summary.saleMarkdown)}
          hint="Below compare-at price"
        />
      </dl>

      <Section
        title="Revenue over time"
        description={`Per ${range.bucket}. Net is after refunds of those orders.`}
        report="revenue"
        query={query}
      >
        <LazyRevenueChart
          series={data.series}
          currency={data.currency}
          monthly={range.bucket === "month"}
        />
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Show as a table
          </summary>
          <Table
            caption="Revenue over time"
            head={[
              range.bucket === "month" ? "Month" : "Day",
              "Orders",
              "Gross",
              "Refunded",
              "Net",
            ]}
            rows={data.series.map((point) => [
              point.bucket,
              point.orders,
              money(point.gross),
              money(point.refunded),
              money(point.net),
            ])}
            empty="No paid orders in this period."
          />
        </details>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        {(data.bestSellers.length
          ? data.bestSellers
          : [
              { slug: "t-shirts", name: "T-Shirts", products: [] },
              { slug: "hoodies", name: "Hoodies", products: [] },
            ]
        ).map((category) => (
          <Section
            key={category.slug}
            title={`Best-selling ${category.name.toLowerCase()}`}
            description="By units sold; sales before refunds."
            report="products"
            query={query}
          >
            <Table
              caption={`Best-selling ${category.name}`}
              head={["Product", "Units", "Sales"]}
              rows={category.products.map((product) => [
                <Link
                  key={product.id}
                  href={`/products/${product.slug}`}
                  target="_blank"
                  className="underline-offset-4 hover:underline"
                >
                  {product.name}
                </Link>,
                product.units,
                money(product.sales),
              ])}
              empty="No sales in this period."
            />
          </Section>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section
          title="Sales by collection"
          description="Products in several collections count in each (current membership)."
          report="collections"
          query={query}
        >
          <Table
            caption="Sales by collection"
            head={["Collection", "Orders", "Units", "Sales"]}
            rows={data.collections.map((row) => [
              row.name,
              row.orders,
              row.units,
              money(row.sales),
            ])}
            empty="No collection sales in this period."
          />
        </Section>
        <Section title="Discount codes" report="discounts" query={query}>
          <Table
            caption="Discount code usage"
            head={["Code", "Orders", "Discount given", "Order totals"]}
            rows={data.discounts.map((row) => [
              <span key={row.code} className="font-mono">
                {row.code}
              </span>,
              row.orders,
              money(row.discount),
              money(row.gross),
            ])}
            empty="No discount codes used in this period."
          />
          {data.markdownUnits ? (
            <p className="text-xs text-muted-foreground">
              Plus {data.markdownUnits} unit{data.markdownUnits === 1 ? "" : "s"} sold on sale,{" "}
              {money(summary.saleMarkdown)} below their compare-at prices.
            </p>
          ) : null}
        </Section>
        <Section title="Payment methods" report="payments" query={query}>
          <Table
            caption="Payment method distribution"
            head={["Method", "Payments", "Amount", "Share"]}
            rows={data.payments.map((row) => [
              methodLabel(row),
              row.payments,
              money(row.amount),
              percent(row.amount, paymentTotal),
            ])}
            empty="No payments in this period."
          />
        </Section>
        <Section
          title="Refunds"
          description="Refunds completed in this period. Reversals are PayPal disputes or chargebacks."
          report="refunds"
          query={query}
        >
          <Table
            caption="Refund totals"
            head={["Provider", "Type", "Count", "Amount"]}
            rows={data.refunds.map((row) => [
              PROVIDER_LABEL[row.provider as keyof typeof PROVIDER_LABEL] ?? row.provider,
              row.reversal ? "Reversal" : "Refund",
              row.refunds,
              money(row.amount),
            ])}
            empty="No refunds in this period."
          />
        </Section>
      </div>

      <Section
        title="Low-stock items"
        description="Right now (not date-filtered): available units at or below each variant's threshold."
        report="low-stock"
        query={query}
      >
        <Table
          caption="Low-stock items"
          head={["Variant", "Available", "Threshold"]}
          rows={data.lowStock.map((row) => [
            <span key={row.sku}>
              {row.productName}{" "}
              <span className="text-muted-foreground">
                · {row.color} / {row.size} · <span className="font-mono text-xs">{row.sku}</span>
              </span>
            </span>,
            row.available,
            row.threshold,
          ])}
          empty="Nothing is running low."
        />
      </Section>
    </div>
  );
}
