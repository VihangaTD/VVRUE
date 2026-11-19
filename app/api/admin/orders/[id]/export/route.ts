import { getRequestMeta } from "@/lib/auth/guards";
import { adminRoute } from "@/lib/auth/admin-route";
import { exportOrderCsv } from "@/lib/services/admin-orders";
import { logAdminAction } from "@/lib/services/audit";

/** Downloads one order's details (lines, prices, addresses, payment and tracking) as CSV. */
export const GET = adminRoute(async (request, context) => {
  const id = new URL(request.url).pathname.split("/").at(-2) ?? "";
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const result = await exportOrderCsv(id);
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  await logAdminAction({
    adminUserId: context.user.id,
    action: "order.export",
    entityType: "order",
    entityId: id,
    summary: `Exported ${result.filename}`,
    ...(await getRequestMeta()),
  });
  return new Response(`﻿${result.csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
    },
  });
});
