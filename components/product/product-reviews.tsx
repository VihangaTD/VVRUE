"use client";

import { BadgeCheck, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { Container } from "@/components/shared/container";
import { MediaImage } from "@/components/shared/media-image";
import { StarRating } from "@/components/shared/star-rating";
import { Button } from "@/components/ui/button";
import { listProductReviewsAction } from "@/lib/actions/reviews";
import { formatDate } from "@/lib/format/date";
import { pluralize } from "@/lib/format/text";
import { cn } from "@/lib/utils";
import { REVIEW_SORT_LABELS, REVIEW_SORTS, type ReviewSort } from "@/lib/validations/reviews";

export type ProductReview = {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  authorName: string;
  isVerifiedPurchase: boolean;
  fitFeedback: string | null;
  createdAt: Date;
  photos: Array<{ id: string; url: string | null; width: number | null; height: number | null }>;
};

const PAGE_SIZE = 6;

/**
 * Approved reviews with the average, a star distribution that doubles as a
 * filter, sorting, and pagination. Review text is rendered as plain text
 * (React escapes it), never as HTML or Markdown.
 */
export function ProductReviews({
  productId,
  summary,
  reviews,
  total,
}: {
  productId: string;
  summary: { count: number; average: number | null; distribution: readonly number[] };
  reviews: ProductReview[];
  total: number;
}) {
  const id = useId();
  const max = Math.max(1, ...summary.distribution);
  const [sort, setSort] = useState<ReviewSort>("newest");
  const [rating, setRating] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: reviews, total });
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  const pageCount = Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  const load = (next: { sort: ReviewSort; rating: number | undefined; page: number }) => {
    setSort(next.sort);
    setRating(next.rating);
    setPage(next.page);
    setError(false);
    startTransition(async () => {
      const result = await listProductReviewsAction({ productId, ...next }).catch(() => null);
      if (!result) {
        setError(true);
        return;
      }
      setData({ items: result.items, total: result.total });
      document.getElementById(`${id}-list`)?.scrollIntoView({ block: "nearest" });
    });
  };

  return (
    <section
      id="reviews"
      aria-labelledby="reviews-title"
      className="scroll-mt-28 border-t border-border py-16"
    >
      <Container>
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[18rem_1fr] lg:gap-16">
          <div className="space-y-6">
            <h2 id="reviews-title" className="display text-5xl sm:text-6xl">
              Reviews
            </h2>
            {summary.count > 0 && summary.average !== null ? (
              <>
                <div className="flex items-end gap-3">
                  <p className="display text-7xl leading-none">{summary.average.toFixed(1)}</p>
                  <div className="space-y-1 pb-1">
                    <StarRating rating={summary.average} className="text-highlight" />
                    <p className="text-xs text-muted-foreground">
                      {pluralize(summary.count, "verified review")}
                    </p>
                  </div>
                </div>
                <ol className="space-y-1" aria-label="Filter by rating">
                  {[5, 4, 3, 2, 1].map((stars) => {
                    const count = summary.distribution[stars - 1] ?? 0;
                    const active = rating === stars;
                    return (
                      <li key={stars}>
                        <button
                          type="button"
                          disabled={count === 0}
                          aria-pressed={active}
                          onClick={() =>
                            load({ sort, rating: active ? undefined : stars, page: 1 })
                          }
                          className={cn(
                            "grid w-full grid-cols-[3.5rem_1fr_2rem] items-center gap-3 px-1 py-1.5 text-left text-xs",
                            "hover:bg-muted disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent",
                            active && "bg-muted font-semibold",
                          )}
                        >
                          <span className="font-mono">
                            {stars} star{stars === 1 ? "" : "s"}
                          </span>
                          <span className="h-1.5 bg-muted-foreground/20" aria-hidden="true">
                            <span
                              className="block h-full bg-foreground"
                              style={{ width: `${(count / max) * 100}%` }}
                            />
                          </span>
                          <span className="text-right font-mono text-muted-foreground">
                            {count}
                            <span className="sr-only">
                              {" "}
                              {pluralize(count, "review")}
                              {active ? ", filter on" : ""}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                No reviews yet. Buyers are invited to review after their order arrives.
              </p>
            )}
          </div>

          {summary.count > 0 ? (
            <div className="space-y-5" aria-busy={pending || undefined}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground" aria-live="polite">
                  {rating ? (
                    <>
                      {pluralize(data.total, `${rating}-star review`)}{" "}
                      <button
                        type="button"
                        onClick={() => load({ sort, rating: undefined, page: 1 })}
                        className="inline-flex items-center gap-1 underline underline-offset-4"
                      >
                        <X aria-hidden="true" className="size-3" /> Show all
                      </button>
                    </>
                  ) : (
                    pluralize(data.total, "review")
                  )}
                </p>
                <label className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Sort</span>
                  <select
                    value={sort}
                    onChange={(event) =>
                      load({ sort: event.target.value as ReviewSort, rating, page: 1 })
                    }
                    className="h-10 border border-input bg-background px-2 text-sm"
                  >
                    {REVIEW_SORTS.map((value) => (
                      <option key={value} value={value}>
                        {REVIEW_SORT_LABELS[value]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  Reviews couldn&apos;t load. Try again.
                </p>
              ) : null}

              <ul
                id={`${id}-list`}
                className={cn("grid gap-4 md:grid-cols-2", pending && "opacity-60")}
              >
                {data.items.map((review) => (
                  <li key={review.id} className="space-y-3 border border-border bg-card p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StarRating rating={review.rating} className="text-highlight" />
                      {review.isVerifiedPurchase ? (
                        <span className="eyebrow inline-flex items-center gap-1 text-success">
                          <BadgeCheck aria-hidden="true" className="size-3.5" />
                          Verified purchase
                        </span>
                      ) : null}
                    </div>
                    {review.title ? <p className="display text-2xl">{review.title}</p> : null}
                    <p className="text-base leading-relaxed break-words whitespace-pre-line text-muted-foreground">
                      {review.body}
                    </p>
                    {review.photos.length ? (
                      <ul className="flex flex-wrap gap-2" aria-label="Customer photos">
                        {review.photos.map((photo, index) =>
                          photo.url ? (
                            <li key={photo.id}>
                              <a
                                href={photo.url}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                className="relative block size-20 overflow-hidden bg-muted"
                              >
                                <MediaImage
                                  src={photo.url}
                                  alt={`Photo ${index + 1} from ${review.authorName}`}
                                  fill
                                  sizes="80px"
                                  className="object-cover"
                                />
                                <span className="sr-only">(opens full size)</span>
                              </a>
                            </li>
                          ) : null,
                        )}
                      </ul>
                    ) : null}
                    <p className="text-xs">
                      {review.authorName} ·{" "}
                      <time dateTime={new Date(review.createdAt).toISOString()}>
                        {formatDate(review.createdAt)}
                      </time>
                      {review.fitFeedback ? ` · Fit: ${review.fitFeedback}` : ""}
                    </p>
                  </li>
                ))}
              </ul>

              {pageCount > 1 ? (
                <nav aria-label="Review pages" className="flex items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || pending}
                    onClick={() => load({ sort, rating, page: page - 1 })}
                  >
                    <ChevronLeft aria-hidden="true" data-icon="inline-start" /> Previous
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Page {page} of {pageCount}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page >= pageCount || pending}
                    onClick={() => load({ sort, rating, page: page + 1 })}
                  >
                    Next <ChevronRight aria-hidden="true" data-icon="inline-end" />
                  </Button>
                </nav>
              ) : null}
            </div>
          ) : null}
        </div>
      </Container>
    </section>
  );
}
