import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

/** URL-driven pager: keeps every other query param, changes `page`. */
export function AdminPagination({
  page,
  pageCount,
  total,
  pageSize,
  pathname,
  searchParams,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  pathname: string;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  if (total === 0) return null;
  const href = (target: number) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(searchParams)) {
      if (key === "page" || value === undefined) continue;
      for (const item of Array.isArray(value) ? value : [value]) params.append(key, item);
    }
    if (target > 1) params.set("page", String(target));
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  };
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-between gap-3 pt-3 text-xs text-muted-foreground"
    >
      <p>
        {from}–{to} of {total}
      </p>
      <div className="flex items-center gap-1">
        {page > 1 ? (
          <Button asChild variant="outline" size="icon-sm" aria-label="Previous page">
            <Link href={href(page - 1)}>
              <ChevronLeft aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="icon-sm" disabled aria-label="Previous page">
            <ChevronLeft aria-hidden="true" />
          </Button>
        )}
        <span className="px-2 font-mono">
          {page} / {pageCount}
        </span>
        {page < pageCount ? (
          <Button asChild variant="outline" size="icon-sm" aria-label="Next page">
            <Link href={href(page + 1)}>
              <ChevronRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="icon-sm" disabled aria-label="Next page">
            <ChevronRight aria-hidden="true" />
          </Button>
        )}
      </div>
    </nav>
  );
}
