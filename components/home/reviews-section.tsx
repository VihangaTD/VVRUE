import { BadgeCheck } from "lucide-react";
import Link from "next/link";

import { StaggerGroup, StaggerItem } from "@/components/animations/stagger";
import { RevealScope } from "@/components/animations/gsap/reveal-scope";
import { SectionHeader } from "@/components/home/section-header";
import { Container } from "@/components/shared/container";
import { StarRating } from "@/components/shared/star-rating";
import { formatDate } from "@/lib/format/date";
import { pluralize, truncate } from "@/lib/format/text";
import type { ResolvedSection } from "@/lib/storefront/home";

type ReviewsSectionProps = Extract<ResolvedSection, { kind: "reviews" }>;

/**
 * Approved customer reviews only. "Verified purchase" is shown only when the
 * review is linked to a paid order. The summary covers every approved review,
 * not just the ones displayed. In demo mode the section says so.
 */
export function ReviewsSection({ id, heading, reviews, summary, demoMode }: ReviewsSectionProps) {
  const titleId = `section-${id}`;
  return (
    <RevealScope
      as="section"
      aria-labelledby={titleId}
      className="border-t border-border py-16 sm:py-24"
    >
      <Container>
        <SectionHeader
          id={titleId}
          heading={heading}
          kicker={
            summary.average !== null
              ? `${summary.average.toFixed(1)} / 5 · ${pluralize(summary.count, "approved review")}${demoMode ? " · demo content" : ""}`
              : null
          }
        />
        <StaggerGroup
          aria-label="Customer reviews"
          className="-mx-4 grid snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] auto-cols-[85%] grid-flow-col gap-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:auto-cols-[45%] sm:px-6 lg:mx-0 lg:grid-flow-row lg:grid-cols-3 lg:gap-5 lg:overflow-visible lg:px-0"
        >
          {reviews.map((review) => (
            <StaggerItem key={review.id} className="snap-start">
              <figure className="flex h-full flex-col gap-4 border border-border bg-card p-6">
                <div className="flex items-center justify-between gap-3">
                  <StarRating rating={review.rating} className="text-highlight" />
                  {review.isVerifiedPurchase ? (
                    <span className="eyebrow inline-flex items-center gap-1 text-success">
                      <BadgeCheck aria-hidden="true" className="size-3.5" />
                      Verified purchase
                    </span>
                  ) : null}
                </div>
                <blockquote className="flex-1 space-y-2">
                  {review.title ? <p className="display text-2xl">{review.title}</p> : null}
                  <p className="text-base leading-relaxed text-muted-foreground">
                    {truncate(review.body, 220)}
                  </p>
                </blockquote>
                <figcaption className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-4 text-xs">
                  <span className="font-medium">{review.authorName}</span>
                  <span className="text-muted-foreground">
                    on{" "}
                    <Link
                      href={`/products/${review.product.slug}`}
                      className="underline underline-offset-2 hover:text-highlight"
                    >
                      {review.product.name}
                    </Link>
                    {" · "}
                    <time dateTime={review.createdAt.toISOString()}>
                      {formatDate(review.createdAt)}
                    </time>
                  </span>
                  {review.fitFeedback ? (
                    <span className="eyebrow w-full text-muted-foreground">
                      Fit: {review.fitFeedback}
                    </span>
                  ) : null}
                </figcaption>
              </figure>
            </StaggerItem>
          ))}
        </StaggerGroup>
      </Container>
    </RevealScope>
  );
}
