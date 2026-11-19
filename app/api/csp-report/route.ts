import { connection } from "next/server";

import { logger } from "@/lib/observability/logger";

/** Content-Security-Policy violation reports (report-uri). Logged without query strings. */
export async function POST(request: Request) {
  await connection();
  const text = await request.text();
  if (text.length > 16_000) return new Response(null, { status: 413 });
  try {
    const body = JSON.parse(text) as
      | { "csp-report"?: Record<string, unknown> }
      | Array<{ type?: string; body?: Record<string, unknown> }>;
    const reports = Array.isArray(body)
      ? body.filter((entry) => entry.type === "csp-violation").map((entry) => entry.body ?? {})
      : [body["csp-report"] ?? {}];
    for (const report of reports.slice(0, 5)) {
      const strip = (value: unknown) =>
        typeof value === "string" ? value.split("?")[0]?.slice(0, 300) : undefined;
      logger.warn("[csp] violation", {
        directive: strip(report["violated-directive"] ?? report.effectiveDirective),
        blocked: strip(report["blocked-uri"] ?? report.blockedURL),
        page: strip(report["document-uri"] ?? report.documentURL),
        source: strip(report["source-file"] ?? report.sourceFile),
      });
    }
  } catch {
    return new Response(null, { status: 400 });
  }
  return new Response(null, { status: 204 });
}
