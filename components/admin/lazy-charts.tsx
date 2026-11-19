"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * Charts load on demand: Recharts is heavy and only needed on the dashboard
 * and analytics screens, so it's split out of every other admin bundle.
 */
const loading = () => <Skeleton className="h-64 w-full" aria-label="Loading chart" />;

export const LazySalesChart = dynamic(
  () => import("@/components/admin/dashboard/sales-chart").then((module) => module.SalesChart),
  { ssr: false, loading },
);

export const LazyRevenueChart = dynamic(
  () => import("@/components/admin/analytics/revenue-chart"),
  {
    ssr: false,
    loading,
  },
);
