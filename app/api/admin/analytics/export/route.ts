import { BRAND } from "@/lib/brand";
import { analyticsCsv, loadAnalytics } from "@/lib/admin/analytics";
import { getRequestMeta } from "@/lib/auth/guards";
import { adminRoute } from "@/lib/auth/admin-route";
import { logAdminAction } from "@/lib/services/audit";
import { isAnalyticsReport, parseAnalyticsRange } from "@/lib/validations/analytics";

/** One analytics report as CSV, for the same date range as the Analytics screen. No personal data. */
export const GET = adminRoute(async (request, context) => {
  const params = new URL(request.url).searchParams;
  const report = params.get("report");
  if (!isAnalyticsReport(report))
    return Response.json({ error: "Unknown report" }, { status: 400 });
  const range = parseAnalyticsRange(params);
  const data = await loadAnalytics(range);
  await logAdminAction({
    adminUserId: context.user.id,
    action: "analytics.export",
    entityType: "analytics",
    summary: `Exported ${report} analytics ${range.from} to ${range.to}`,
    changes: { report, from: range.from, to: range.to },
    ...(await getRequestMeta()),
  });
  return new Response(`﻿${analyticsCsv(data, report)}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${BRAND.name.toLowerCase()}-${report}-${range.from}-to-${range.to}.csv"`,
    },
  });
});
