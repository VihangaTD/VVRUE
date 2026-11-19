"use server";

import { updateTag } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { logger } from "@/lib/observability/logger";
import { CACHE_TAGS, productTag } from "@/lib/cache-tags";
import { hashToken } from "@/lib/security/tokens";
import { isDomainError } from "@/lib/services/errors";
import { hitRateLimit } from "@/lib/services/rate-limit";
import {
  confirmReviewPhoto,
  createReviewPhotoUpload,
  listApprovedReviews,
  removeReviewPhoto,
  submitInvitedReview,
} from "@/lib/services/reviews";
import { reviewFormSchema, reviewListQuerySchema } from "@/lib/validations/reviews";

const HOUR = 60 * 60_000;

async function clientKey(scope: string) {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return `${scope}:ip:${hashToken(`${scope}:${ip}`)}`;
}

/** Per-IP limit on review endpoints (tokens are unguessable; this caps abuse anyway). */
async function limited(scope: string, limit: number) {
  const state = await hitRateLimit(await clientKey(scope), { limit: limit + 1, windowMs: HOUR });
  return state.count > limit;
}

const TOO_MANY = "Too many attempts. Please wait a little and try again.";

// -----------------------------------------------------------------------------
// Public review list (product page)
// -----------------------------------------------------------------------------

/** One page of a product's approved reviews, sorted and optionally filtered by stars. */
export async function listProductReviewsAction(input: unknown) {
  const query = reviewListQuerySchema.safeParse(input);
  if (!query.success) return null;
  return listApprovedReviews(query.data.productId, {
    page: query.data.page,
    sort: query.data.sort,
    rating: query.data.rating,
    pageSize: 6,
  });
}

// -----------------------------------------------------------------------------
// Invited review submission
// -----------------------------------------------------------------------------

export type ReviewFormState =
  | { status: "idle" }
  | { status: "success"; message: string }
  | {
      status: "error";
      message: string;
      fieldErrors?: Record<string, string>;
      /** What the shopper typed, so the form can be refilled (React resets it after submit). */
      values?: Record<string, string>;
    };

export async function submitInvitedReviewAction(
  _previous: ReviewFormState,
  formData: FormData,
): Promise<ReviewFormState> {
  const field = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const values = Object.fromEntries(
    ["rating", "title", "body", "authorName", "fitFeedback"].map((key) => [key, field(key)]),
  );
  if (await limited("review-submit", 20)) {
    return { status: "error", message: TOO_MANY, values };
  }
  const parsed = reviewFormSchema.safeParse({
    rating: values.rating || undefined,
    title: values.title,
    body: values.body,
    authorName: values.authorName,
    fitFeedback: values.fitFeedback || undefined,
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { status: "error", message: "Check the highlighted fields.", fieldErrors, values };
  }
  try {
    const result = await submitInvitedReview(field("token"), parsed.data);
    if (result.published) {
      updateTag(CACHE_TAGS.reviews);
      updateTag(productTag(result.productSlug));
    }
    return {
      status: "success",
      message: result.published
        ? "Thanks! Your review is live."
        : "Thanks! Your review will appear once we've had a quick look.",
    };
  } catch (error) {
    if (isDomainError(error)) return { status: "error", message: error.message, values };
    logger.error("[reviews] submit failed", error);
    return { status: "error", message: "We couldn't save your review. Please try again.", values };
  }
}

// -----------------------------------------------------------------------------
// Review photos
// -----------------------------------------------------------------------------

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(scope: string, limit: number, task: () => Promise<T>): Promise<Result<T>> {
  if (await limited(scope, limit)) return { ok: false, error: TOO_MANY };
  try {
    return { ok: true, data: await task() };
  } catch (error) {
    if (isDomainError(error)) return { ok: false, error: error.message };
    logger.error(`[reviews] ${scope} failed`, error);
    return { ok: false, error: "Something went wrong with that photo. Try again." };
  }
}

const tokenSchema = z.string().max(120);

export async function createReviewPhotoUploadAction(input: unknown) {
  const parsed = z
    .object({ token: tokenSchema, mimeType: z.string().max(100), size: z.number().int() })
    .safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Invalid photo." };
  return run("review-photo", 30, () =>
    createReviewPhotoUpload(parsed.data.token, {
      mimeType: parsed.data.mimeType,
      size: parsed.data.size,
    }),
  );
}

export async function confirmReviewPhotoAction(input: unknown) {
  const parsed = z.object({ token: tokenSchema, publicId: z.string().max(200) }).safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Invalid photo." };
  return run("review-photo", 30, () => confirmReviewPhoto(parsed.data.token, parsed.data.publicId));
}

export async function removeReviewPhotoAction(input: unknown) {
  const parsed = z
    .object({ token: tokenSchema, photoId: z.string().regex(/^[a-z0-9]{1,64}$/i) })
    .safeParse(input);
  if (!parsed.success) return { ok: false as const, error: "Invalid photo." };
  return run("review-photo", 30, () => removeReviewPhoto(parsed.data.token, parsed.data.photoId));
}
