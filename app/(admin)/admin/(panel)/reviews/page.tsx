import { Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminPagination } from "@/components/admin/pagination";
import { ReviewModerationList } from "@/components/admin/reviews/review-moderation-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import {
  adminReviewFiltersSchema,
  listReviewsForAdmin,
  type AdminReviewFilters,
} from "@/lib/services/reviews";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Reviews" };

async function load(filters: AdminReviewFilters) {
  await requireAdmin();
  return listReviewsForAdmin(filters);
}

const STATUS_TABS = [
  ["PENDING", "Pending"],
  ["APPROVED", "Published"],
  ["HIDDEN", "Hidden"],
  ["REJECTED", "Rejected"],
  ["", "All"],
] as const;

const selectClass = "h-10 border border-input bg-card px-2 text-sm";

export default async function ReviewsPage({ searchParams }: PageProps<"/admin/reviews">) {
  await requireAdminPage();
  const params = await searchParams;
  const raw = Object.fromEntries(
    Object.entries(params).flatMap(([key, value]) =>
      typeof value === "string" && value !== "" ? [[key, value]] : [],
    ),
  );
  // Pending is the default queue; "all" shows every status.
  const statusParam = typeof params.status === "string" ? params.status : "PENDING";
  const parsed = adminReviewFiltersSchema.safeParse({
    ...raw,
    status: statusParam === "all" ? undefined : statusParam,
  });
  const filters: AdminReviewFilters = parsed.success ? parsed.data : { page: 1, status: "PENDING" };
  const data = await load(filters);
  const activeTab = filters.status ?? "";

  const tabHref = (status: string) => {
    const next = new URLSearchParams();
    next.set("status", status || "all");
    for (const key of ["q", "rating", "verified"] as const) {
      if (typeof params[key] === "string" && params[key]) next.set(key, params[key] as string);
    }
    return `/admin/reviews?${next.toString()}`;
  };

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Reviews"
        description="Every review comes from a buyer's single-use invitation link. Moderation changes visibility only; review text and ratings can't be edited."
      />
      <nav aria-label="Review status" className="flex flex-wrap gap-1 border-b border-border">
        {STATUS_TABS.map(([value, label]) => (
          <Link
            key={label}
            href={tabHref(value)}
            aria-current={activeTab === value ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex h-10 items-center gap-1.5 border-b-2 px-3 text-sm",
              activeTab === value
                ? "border-foreground font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
            {value ? (
              <span className="font-mono text-xs text-muted-foreground">
                {data.counts[value] ?? 0}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>
      <form
        method="get"
        role="search"
        aria-label="Filter reviews"
        className="flex flex-col gap-2 sm:flex-row sm:flex-wrap"
      >
        <input type="hidden" name="status" value={activeTab || "all"} />
        <label htmlFor="reviews-q" className="sr-only">
          Search reviews
        </label>
        <Input
          id="reviews-q"
          name="q"
          defaultValue={filters.q}
          placeholder="Product, reviewer, email, or title"
          className="bg-card sm:max-w-xs"
        />
        <label htmlFor="reviews-rating" className="sr-only">
          Rating
        </label>
        <select
          id="reviews-rating"
          name="rating"
          defaultValue={filters.rating ?? ""}
          className={selectClass}
        >
          <option value="">Any rating</option>
          {[5, 4, 3, 2, 1].map((stars) => (
            <option key={stars} value={stars}>
              {stars} star{stars === 1 ? "" : "s"}
            </option>
          ))}
        </select>
        <label htmlFor="reviews-verified" className="sr-only">
          Verified purchase
        </label>
        <select
          id="reviews-verified"
          name="verified"
          defaultValue={filters.verified ?? ""}
          className={selectClass}
        >
          <option value="">Verified or not</option>
          <option value="yes">Verified purchases</option>
          <option value="no">Not verified (older reviews)</option>
        </select>
        <Button type="submit" variant="outline" className="h-10">
          <Search aria-hidden="true" data-icon="inline-start" /> Filter
        </Button>
      </form>
      <ReviewModerationList
        rows={data.rows}
        filtered={Boolean(filters.q || filters.rating || filters.verified)}
      />
      <AdminPagination
        page={data.page}
        pageCount={data.pageCount}
        total={data.total}
        pageSize={data.pageSize}
        pathname="/admin/reviews"
        searchParams={params}
      />
    </div>
  );
}
