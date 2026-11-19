import { BRAND } from "@/lib/brand";
import { adminRoute } from "@/lib/auth/admin-route";
import { logAdminAction } from "@/lib/services/audit";
import { exportInventoryCsv } from "@/lib/services/admin-inventory";
import { getRequestMeta } from "@/lib/auth/guards";

/** Downloads every variant's stock as CSV (edit the stock column and import it back). */
export const GET = adminRoute(async (_request, context) => {
  const csv = await exportInventoryCsv();
  await logAdminAction({
    adminUserId: context.user.id,
    action: "inventory.export",
    entityType: "inventory",
    summary: "Exported inventory CSV",
    ...(await getRequestMeta()),
  });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${BRAND.name.toLowerCase()}-inventory-${date}.csv"`,
    },
  });
});
