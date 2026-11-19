import { BRAND } from "@/lib/brand";
import { getRequestMeta } from "@/lib/auth/guards";
import { adminRoute } from "@/lib/auth/admin-route";
import { toCsv } from "@/lib/inventory/csv";
import { logAdminAction } from "@/lib/services/audit";
import { subscriberCsvRows } from "@/lib/services/newsletter";

const STATUSES = ["PENDING", "SUBSCRIBED", "UNSUBSCRIBED"] as const;

/**
 * Downloads newsletter subscribers as CSV (with consent records), filtered
 * like the Subscribers screen. Owners and admins only: it's personal data.
 */
export const GET = adminRoute(
  async (request, context) => {
    const params = new URL(request.url).searchParams;
    const statusParam = params.get("status");
    const status = STATUSES.find((value) => value === statusParam);
    const q = params.get("q")?.slice(0, 100) || undefined;
    const rows = await subscriberCsvRows({ status, q });
    await logAdminAction({
      adminUserId: context.user.id,
      action: "subscribers.export",
      entityType: "subscriber",
      summary: `Exported ${rows.length - 1} subscriber${rows.length === 2 ? "" : "s"} as CSV`,
      changes: { status: status ?? null, q: q ?? null },
      ...(await getRequestMeta()),
    });
    const date = new Date().toISOString().slice(0, 10);
    return new Response(`﻿${toCsv(rows)}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${BRAND.name.toLowerCase()}-subscribers-${date}.csv"`,
      },
    });
  },
  { roles: ["OWNER", "ADMIN"] },
);
