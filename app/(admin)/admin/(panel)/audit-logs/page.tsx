import { Search } from "lucide-react";
import type { Metadata } from "next";

import { AuditLogTable, type AuditRow } from "@/components/admin/audit-log-table";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminPagination } from "@/components/admin/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { listAuditLog } from "@/lib/services/audit";

export const metadata: Metadata = { title: "Audit Logs" };

const AREAS = [
  { value: "", label: "All areas" },
  { value: "auth.", label: "Sign-in & sessions" },
  { value: "media.", label: "Media" },
  { value: "product.", label: "Products" },
  { value: "order.", label: "Orders" },
  { value: "settings.", label: "Settings" },
] as const;

const PAGE_SIZE = 50;

async function loadAuditLog(params: { area: string; q: string; page: number }) {
  await requireAdmin();
  const result = await listAuditLog({
    actionPrefix: AREAS.some((area) => area.value === params.area)
      ? params.area || undefined
      : undefined,
    q: params.q || undefined,
    page: params.page,
    pageSize: PAGE_SIZE,
  });
  const rows: AuditRow[] = result.items.map((item) => ({
    id: item.id,
    action: item.action,
    summary: item.summary,
    entityType: item.entityType,
    entityId: item.entityId,
    actor: item.adminUser ? `${item.adminUser.name} (${item.adminUser.email})` : null,
    ipAddress: item.ipAddress,
    createdAt: item.createdAt.toISOString(),
    changes: item.changes === null ? null : JSON.stringify(item.changes, null, 2),
  }));
  return { ...result, rows };
}

export default async function AuditLogsPage({ searchParams }: PageProps<"/admin/audit-logs">) {
  await requireAdminPage();
  const params = await searchParams;
  const area = typeof params.area === "string" ? params.area : "";
  const q = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const page = Math.max(1, Number(params.page) || 1);
  const data = await loadAuditLog({ area, q, page });

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Audit Logs"
        description="Every sign-in attempt and admin change, newest first. Secrets are redacted before they're stored."
      />
      <form method="get" className="flex flex-col gap-2 sm:flex-row" role="search">
        <label htmlFor="audit-area" className="sr-only">
          Area
        </label>
        <select
          id="audit-area"
          name="area"
          defaultValue={area}
          className="h-10 border border-input bg-card px-3 text-sm sm:w-56"
        >
          {AREAS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <label htmlFor="audit-q" className="sr-only">
          Search
        </label>
        <Input
          id="audit-q"
          name="q"
          defaultValue={q}
          placeholder="Search details, action, or IP"
          className="bg-card sm:max-w-sm"
        />
        <Button type="submit" variant="outline" className="h-10">
          <Search aria-hidden="true" data-icon="inline-start" />
          Filter
        </Button>
      </form>
      <AuditLogTable rows={data.rows} />
      <AdminPagination
        page={data.page}
        pageCount={data.pageCount}
        total={data.total}
        pageSize={data.pageSize}
        pathname="/admin/audit-logs"
        searchParams={params}
      />
    </div>
  );
}
