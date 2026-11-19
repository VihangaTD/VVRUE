"use client";

import { DataTable, type AdminColumn } from "@/components/admin/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { formatDateTime } from "@/lib/format/date";
import { cn } from "@/lib/utils";

export type AuditRow = {
  id: string;
  action: string;
  summary: string | null;
  entityType: string;
  entityId: string | null;
  actor: string | null;
  ipAddress: string | null;
  createdAt: string;
  changes: string | null;
};

const WARNING = /login_failed|login_blocked|session_invalidated|delete/;

function ActionLabel({ action }: { action: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center border px-1.5 py-0.5 font-mono text-[0.8125rem] whitespace-nowrap",
        WARNING.test(action)
          ? "border-highlight/40 text-highlight"
          : "border-border text-foreground",
      )}
    >
      {action}
    </span>
  );
}

const columns: AdminColumn<AuditRow>[] = [
  {
    id: "time",
    header: "Time",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-muted-foreground">
        {formatDateTime(row.original.createdAt)}
      </span>
    ),
  },
  {
    id: "action",
    header: "Action",
    cell: ({ row }) => <ActionLabel action={row.original.action} />,
  },
  {
    id: "summary",
    header: "Details",
    cell: ({ row }) => (
      <div className="max-w-md">
        <p className="truncate">{row.original.summary ?? "—"}</p>
        {row.original.changes ? (
          <details className="mt-1 text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none">Changes</summary>
            <pre className="mt-1 max-h-40 overflow-auto bg-muted p-2 font-mono text-[0.8125rem] whitespace-pre-wrap">
              {row.original.changes}
            </pre>
          </details>
        ) : null}
      </div>
    ),
  },
  {
    id: "actor",
    header: "Admin",
    cell: ({ row }) => (
      <span className="whitespace-nowrap">{row.original.actor ?? "System / visitor"}</span>
    ),
  },
  {
    id: "ip",
    header: "IP",
    cell: ({ row }) => (
      <span className="font-mono text-xs text-muted-foreground">
        {row.original.ipAddress ?? "—"}
      </span>
    ),
  },
];

export function AuditLogTable({ rows }: { rows: AuditRow[] }) {
  return (
    <DataTable
      caption="Audit log entries"
      columns={columns}
      data={rows}
      getRowId={(row) => row.id}
      empty={
        <EmptyState
          title="No matching entries"
          description="Try a different area or search term."
          className="py-10"
        />
      }
      mobileCard={(row) => (
        <div className="space-y-1.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <ActionLabel action={row.action} />
            <span className="text-xs text-muted-foreground">{formatDateTime(row.createdAt)}</span>
          </div>
          <p>{row.summary ?? "—"}</p>
          <p className="text-xs text-muted-foreground">
            {row.actor ?? "System / visitor"} · {row.ipAddress ?? "—"}
          </p>
        </div>
      )}
    />
  );
}
