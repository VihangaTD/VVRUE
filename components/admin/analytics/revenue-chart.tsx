"use client";

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { formatPrice } from "@/lib/format/currency";

export type RevenuePoint = {
  bucket: string;
  orders: number;
  gross: number;
  refunded: number;
  net: number;
};

const config = {
  net: { label: "Net revenue", color: "var(--color-rust)" },
  refunded: { label: "Refunded", color: "var(--color-olive)" },
} satisfies ChartConfig;

function bucketLabel(bucket: string, monthly: boolean, long = false) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...(monthly
      ? { month: "short", year: long ? "numeric" : "2-digit" }
      : { month: "short", day: "numeric" }),
  }).format(new Date(`${bucket}T00:00:00Z`));
}

/** Net revenue (after refunds) and refunds per day or month, from paid orders only. */
export default function RevenueChart({
  series,
  currency,
  monthly,
}: {
  series: RevenuePoint[];
  currency: string;
  monthly: boolean;
}) {
  const data = series.map((point) => ({
    ...point,
    netMajor: point.net / 100,
    refundedMajor: point.refunded / 100,
  }));
  return (
    <ChartContainer config={config} className="aspect-auto h-72 w-full">
      <AreaChart data={data} margin={{ left: 4, right: 8, top: 8 }} accessibilityLayer>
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
              formatter={(_value, name, item) => {
                const point = item.payload as RevenuePoint;
                return name === "netMajor"
                  ? `Net ${formatPrice(point.net, currency)} · ${point.orders} order${point.orders === 1 ? "" : "s"}`
                  : `Refunded ${formatPrice(point.refunded, currency)}`;
              }}
            />
          }
        />
        <Area
          dataKey="netMajor"
          type="monotone"
          stroke="var(--color-net)"
          fill="var(--color-net)"
          fillOpacity={0.15}
          strokeWidth={2}
        />
        <Area
          dataKey="refundedMajor"
          type="monotone"
          stroke="var(--color-refunded)"
          fill="var(--color-refunded)"
          fillOpacity={0.1}
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />
      </AreaChart>
    </ChartContainer>
  );
}
