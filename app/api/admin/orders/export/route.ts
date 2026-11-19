import { BRAND } from "@/lib/brand";
import { getRequestMeta } from "@/lib/auth/guards";
import { adminRoute } from "@/lib/auth/admin-route";
import { exportOrdersCsv } from "@/lib/services/admin-orders";
import { logAdminAction } from "@/lib/services/audit";
import { parseOrderFilters } from "@/lib/validations/admin-orders";

/** Downloads the order list as CSV, with the same filters and sort as the Orders screen. */
export const GET = adminRoute(async (request, context) => {
  const filters = parseOrderFilters(new URL(request.url).searchParams);
  const { csv, count } = await exportOrdersCsv(filters);
  await logAdminAction({
    adminUserId: context.user.id,
    action: "orders.export",
    entityType: "order",
    summary: `Exported ${count} order${count === 1 ? "" : "s"} as CSV`,
    changes: { filters },
    ...(await getRequestMeta()),
  });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${BRAND.name.toLowerCase()}-orders-${date}.csv"`,
    },
  });
});
