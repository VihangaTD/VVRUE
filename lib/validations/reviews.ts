import { z } from "zod";

/** Review form and listing rules, shared by the browser (UX) and the server (authoritative). */

export const REVIEW_SORTS = ["newest", "oldest", "highest", "lowest"] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

export const REVIEW_SORT_LABELS: Record<ReviewSort, string> = {
  newest: "Newest",
  oldest: "Oldest",
  highest: "Highest rated",
  lowest: "Lowest rated",
};

export const FIT_OPTIONS = ["Runs small", "True to size", "Runs large"] as const;

export const MAX_REVIEW_PHOTOS = 3;
export const REVIEW_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const REVIEW_PHOTO_FORMATS = ["jpg", "jpeg", "png", "webp"] as const;
export const REVIEW_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Collapses runs of whitespace and strips control characters from shopper text. */
const cleanText = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export const reviewFormSchema = z.object({
  rating: z.coerce
    .number({ error: "Choose a star rating" })
    .int("Choose a star rating")
    .min(1, "Choose a star rating")
    .max(5, "Choose a star rating"),
  title: z
    .string({ error: "Give your review a title" })
    .transform(cleanText)
    .pipe(
      z.string().min(2, "Give your review a title").max(100, "Keep the title under 100 characters"),
    ),
  body: z
    .string({ error: "Tell us a bit more" })
    .transform(cleanText)
    .pipe(
      z
        .string()
        .min(20, "Tell us a bit more (20+ characters)")
        .max(3000, "Keep it under 3,000 characters"),
    ),
  authorName: z
    .string({ error: "Enter the name to show" })
    .transform(cleanText)
    .pipe(z.string().min(1, "Enter the name to show").max(40, "Keep it under 40 characters")),
  fitFeedback: z.enum(FIT_OPTIONS).optional(),
});

export type ReviewFormInput = z.input<typeof reviewFormSchema>;

export const reviewListQuerySchema = z.object({
  productId: z.string().regex(/^[a-z0-9]{1,64}$/i),
  sort: z.enum(REVIEW_SORTS).catch("newest"),
  rating: z.coerce.number().int().min(1).max(5).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(500).catch(1),
});
