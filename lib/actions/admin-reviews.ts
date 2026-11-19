"use server";

import { updateTag } from "next/cache";
import { z } from "zod";

import { adminAction } from "@/lib/auth/admin-action";
import { CACHE_TAGS, productTag } from "@/lib/cache-tags";
import { moderateReviews, setReviewPhotoHidden } from "@/lib/services/reviews";
import { idSchema } from "@/lib/validations/common";

/**
 * Review moderation. Staff can approve, reject, hide, or restore reviews and
 * hide photos; nobody can write, edit, or re-rate a review (the database
 * refuses content changes), so ratings can't be fabricated.
 */

function refresh(slugs: Iterable<string>) {
  updateTag(CACHE_TAGS.reviews);
  for (const slug of new Set(slugs)) updateTag(productTag(slug));
}

export const moderateReviewsAction = adminAction(
  z.object({
    ids: z.array(idSchema).min(1, "Select at least one review").max(100),
    action: z.enum(["approve", "reject", "hide"]),
    note: z.string().trim().max(300).optional(),
  }),
  async ({ ids, action, note }, { context, audit }) => {
    const changed = await moderateReviews({ ids, action, note, adminUserId: context.user.id });
    refresh(changed.map((review) => review.productSlug));
    for (const review of changed) {
      await audit({
        action: `review.${action}`,
        entityType: "review",
        entityId: review.id,
        summary: `Review ${review.from.toLowerCase()} → ${review.to.toLowerCase()}${note ? `: ${note}` : ""}`,
        changes: { from: review.from, to: review.to, note: note ?? null },
      });
    }
    return { changed: changed.length, skipped: ids.length - changed.length };
  },
);

export const setReviewPhotoHiddenAction = adminAction(
  z.object({ photoId: idSchema, hidden: z.boolean() }),
  async ({ photoId, hidden }, { audit }) => {
    const result = await setReviewPhotoHidden(photoId, hidden);
    refresh([result.productSlug]);
    await audit({
      action: hidden ? "review.photo.hide" : "review.photo.show",
      entityType: "review",
      entityId: result.reviewId,
      summary: hidden ? "Hid a review photo" : "Showed a review photo",
      changes: { photoId, hidden },
    });
    return { hidden };
  },
);
