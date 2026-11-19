import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { InvitedReviewForm } from "@/components/reviews/invited-review-form";
import { Container } from "@/components/shared/container";
import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatLongDate } from "@/lib/format/date";
import { formatOrderNumber } from "@/lib/format/order-status";
import {
  INVITATION_MESSAGES,
  isReviewPhotoUploadEnabled,
  resolveReviewInvitation,
} from "@/lib/services/reviews";

export const metadata: Metadata = {
  title: "Write a review",
  robots: { index: false, follow: false },
  // The link carries a single-use token: never send it to other sites.
  referrer: "no-referrer",
};

async function ReviewContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const resolved = await resolveReviewInvitation(token);

  if (resolved.state !== "valid") {
    return (
      <div className="mx-auto max-w-xl space-y-6 text-center">
        <h1 className="display text-[clamp(2.5rem,7vw,4.5rem)]">
          {resolved.state === "used" ? "Thank you" : "Review link"}
        </h1>
        <p role="status" className="text-sm text-muted-foreground">
          {INVITATION_MESSAGES[resolved.state]}
        </p>
        <Button asChild variant="outline">
          <Link href="/shop">Back to the shop</Link>
        </Button>
      </div>
    );
  }

  const { invitation } = resolved;
  const item = invitation.order.items.find((entry) => entry.productId === invitation.productId);
  const address = invitation.order.addresses[0];
  const defaultName = address ? `${address.firstName} ${address.lastName.slice(0, 1)}.`.trim() : "";

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header className="space-y-3">
        <p className="eyebrow text-muted-foreground">
          Order {formatOrderNumber(invitation.order.orderNumber)} · Verified purchase
        </p>
        <h1 className="display text-[clamp(2.5rem,7vw,4.5rem)]">How&apos;s the fit?</h1>
        <div className="flex items-center gap-4">
          <div className="relative size-16 shrink-0 overflow-hidden bg-muted">
            {item?.imageUrl ? (
              <MediaImage src={item.imageUrl} alt="" fill sizes="64px" className="object-cover" />
            ) : null}
          </div>
          <div>
            <p className="font-medium">{invitation.product.name}</p>
            {item ? (
              <p className="text-xs text-muted-foreground">
                {item.color} · {item.size}
              </p>
            ) : null}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          This link works once and expires on {formatLongDate(invitation.expiresAt)}. Reviews are
          checked before they&apos;re published.
        </p>
      </header>
      <InvitedReviewForm
        token={token}
        productName={invitation.product.name}
        defaultName={defaultName}
        photosEnabled={isReviewPhotoUploadEnabled()}
        initialPhotos={invitation.photos.flatMap((photo) =>
          photo.url ? [{ id: photo.id, url: photo.url }] : [],
        )}
      />
    </div>
  );
}

export default function WriteReviewPage({ searchParams }: PageProps<"/reviews/write">) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense
        fallback={
          <div className="mx-auto max-w-2xl space-y-4" aria-busy="true" aria-label="Loading">
            <Skeleton className="h-16 w-2/3" />
            <Skeleton className="h-80" />
          </div>
        }
      >
        <ReviewContent searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}
