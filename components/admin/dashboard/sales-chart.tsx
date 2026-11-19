"use client";

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { SeriesPoint } from "@/lib/admin/periods";
import { formatPrice } from "@/lib/format/currency";

const config = {
  revenue: { label: "Revenue", color: "var(--color-rust)" },
  orders: { label: "Orders", color: "var(--color-olive)" },
} satisfies ChartConfig;

function bucketLabel(bucket: string, monthly: boolean, long = false) {
  const date = new Date(`${bucket}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...(monthly
      ? { month: "short", year: long ? "numeric" : "2-digit" }
      : { month: "short", day: "numeric" }),
  }).format(date);
}

/** Paid revenue per day or month. All points come from the database (zeros included). */
export function SalesChart({
  series,
  currency,
  monthly,
}: {
  series: SeriesPoint[];
  currency: string;
  monthly: boolean;
}) {
  const data = series.map((point) => ({ ...point, revenueMajor: point.revenue / 100 }));
  return (
    <ChartContainer config={config} className="aspect-auto h-64 w-full">
      <AreaChart data={data} margin={{ left: 4, right: 8, top: 8 }} accessibilityLayer>
        <defs>
          <linearGradient id="fillRevenue" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-revenue)" stopOpacity={0.35} />
            <stop offset="95%" stopColor="var(--color-revenue)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="bucket"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tickFormatter={(value: string) => bucketLabel(value, monthly)}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={56}
          tickFormatter={(value: number) =>
            new Intl.NumberFormat("en-US", {
              style: "currency",
              currency,
              notation: "compact",
              maximumFractionDigits: 1,
            }).format(value)
          }
        />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => {
                const bucket = payload?.[0]?.payload?.bucket as string | undefined;
                return bucket ? bucketLabel(bucket, monthly, true) : "";
              }}
              formatter={(_value, _name, item) => {
                const point = item.payload as SeriesPoint;
                return (
                  <div className="flex w-full justify-between gap-4">
                    <span className="text-muted-foreground">
                      {point.orders} order{point.orders === 1 ? "" : "s"}
                    </span>
                    <span className="font-mono font-medium">
                      {formatPrice(point.revenue, currency)}
                    </span>
                  </div>
                );
              }}
            />
          }
        />
        <Area
          dataKey="revenueMajor"
          name="revenue"
          type="monotone"
          stroke="var(--color-revenue)"
          strokeWidth={2}
          fill="url(#fillRevenue)"
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
