"use client";

import { tableFeatures, useTable, type ColumnDef, type RowData } from "@tanstack/react-table";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

const features = tableFeatures({});

export type AdminColumn<T extends RowData> = ColumnDef<typeof features, T>;

/**
 * Admin data table. Data arrives already sorted/filtered/paginated by the
 * server (URL state); this renders it as a table from `md` and, when
 * `mobileCard` is given, as stacked cards on phones (no sideways scrolling).
 */
export function DataTable<T extends RowData>({
  columns,
  data,
  getRowId,
  caption,
  empty,
  mobileCard,
  className,
}: {
  columns: AdminColumn<T>[];
  data: T[];
  getRowId: (row: T) => string;
  caption: string;
  empty: React.ReactNode;
  mobileCard?: (row: T) => React.ReactNode;
  className?: string;
}) {
  const table = useTable({ features, data, columns, getRowId: (row) => getRowId(row) });

  if (data.length === 0) return <>{empty}</>;

  return (
    <div className={cn("min-w-0", className)}>
      {mobileCard ? (
        <ul className="space-y-2 md:hidden" aria-label={caption}>
          {data.map((row) => (
            <li key={getRowId(row)} className="border border-border bg-card p-4">
              {mobileCard(row)}
            </li>
          ))}
        </ul>
      ) : null}
      <div
        className={cn(
          "overflow-x-auto border border-border bg-card",
          mobileCard && "hidden md:block",
        )}
      >
        <Table>
          <caption className="sr-only">{caption}</caption>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id} className="bg-muted/45 hover:bg-muted/45">
                {group.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className="h-10 px-3 text-xs font-medium whitespace-nowrap text-muted-foreground"
                  >
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id} className="px-3 py-3 text-sm">
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
