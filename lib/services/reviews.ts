import "server-only";

import { z } from "zod";

import { logger } from "@/lib/observability/logger";
import { prisma } from "@/lib/db/prisma";
import type { DbClient } from "@/lib/db/types";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ReviewStatus } from "@/lib/generated/prisma/enums";
import {
  createUploadTicket,
  destroyResource,
  fetchResource,
  getCloudinaryConfig,
  isOwnPublicId,
} from "@/lib/media/cloudinary";
import {
  newInvitationNonce,
  parseReviewToken,
  signReviewToken,
  verifyReviewToken,
} from "@/lib/reviews/tokens";
import { publishedProductWhere } from "@/lib/services/catalog";
import { DomainError } from "@/lib/services/errors";
import { getSetting } from "@/lib/services/settings";
import {
  REVIEW_PHOTO_FORMATS,
  REVIEW_PHOTO_MAX_BYTES,
  REVIEW_PHOTO_MIME_TYPES,
  REVIEW_SORTS,
  MAX_REVIEW_PHOTOS,
  reviewFormSchema,
  type ReviewSort,
} from "@/lib/validations/reviews";

/**
 * Customer reviews. Every review comes from a verified purchase: a buyer
 * gets a single-use, expiring invitation per product after delivery, and
 * nobody (staff included) can write or edit a review's content. Moderation
 * only changes status: pending → approved or rejected; approved → hidden.
 */

// -----------------------------------------------------------------------------
// Public listing
// -----------------------------------------------------------------------------

const publicReviewSelect = {
  id: true,
  authorName: true,
  rating: true,
  title: true,
  body: true,
  fitFeedback: true,
  isVerifiedPurchase: true,
  createdAt: true,
  photos: {
    where: { hidden: false, status: "UPLOADED" },
    orderBy: { createdAt: "asc" },
    select: { id: true, url: true, width: true, height: true },
  },
} satisfies Prisma.CustomerReviewSelect;

export type PublicReview = Prisma.CustomerReviewGetPayload<{ select: typeof publicReviewSelect }>;

const SORT_ORDER: Record<ReviewSort, Prisma.CustomerReviewOrderByWithRelationInput[]> = {
  newest: [{ createdAt: "desc" }, { id: "desc" }],
  oldest: [{ createdAt: "asc" }, { id: "asc" }],
  highest: [{ rating: "desc" }, { createdAt: "desc" }, { id: "desc" }],
  lowest: [{ rating: "asc" }, { createdAt: "desc" }, { id: "desc" }],
};

/** Approved reviews of one product: sortable, filterable by star rating, paginated. */
export async function listApprovedReviews(
  productId: string,
  {
    page = 1,
    pageSize = 6,
    sort = "newest",
    rating,
  }: { page?: number; pageSize?: number; sort?: ReviewSort; rating?: number } = {},
  db: DbClient = prisma,
) {
  const where: Prisma.CustomerReviewWhereInput = {
    productId,
    status: "APPROVED",
    ...(rating ? { rating } : {}),
  };
  const safeSort = (REVIEW_SORTS as readonly string[]).includes(sort) ? sort : "newest";
  const [total, items] = await Promise.all([
    db.customerReview.count({ where }),
    db.customerReview.findMany({
      where,
      orderBy: SORT_ORDER[safeSort],
      skip: (Math.max(1, page) - 1) * pageSize,
      take: pageSize,
      select: publicReviewSelect,
    }),
  ]);
  return { items, total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
}

export type ReviewSummary = {
  count: number;
  average: number | null;
  /** Count per star rating, index 0 = 1 star. */
  distribution: [number, number, number, number, number];
};

/** Average and distribution over approved reviews only. */
export async function getReviewSummary(
  productId: string,
  db: DbClient = prisma,
): Promise<ReviewSummary> {
  const groups = await db.customerReview.groupBy({
    by: ["rating"],
    where: { productId, status: "APPROVED" },
    _count: { _all: true },
  });
  const distribution: ReviewSummary["distribution"] = [0, 0, 0, 0, 0];
  let count = 0;
  let sum = 0;
  for (const group of groups) {
    const index = group.rating - 1;
    if (index >= 0 && index < 5) distribution[index as 0 | 1 | 2 | 3 | 4] = group._count._all;
    count += group._count._all;
    sum += group.rating * group._count._all;
  }
  return { count, average: count ? Math.round((sum / count) * 10) / 10 : null, distribution };
}

/** Latest approved reviews across the store, with the product they're about. */
export async function listRecentApprovedReviews(
  { limit = 6, minRating = 1 }: { limit?: number; minRating?: number } = {},
  db: DbClient = prisma,
) {
  return db.customerReview.findMany({
    where: { status: "APPROVED", rating: { gte: minRating }, product: publishedProductWhere },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      authorName: true,
      rating: true,
      title: true,
      body: true,
      fitFeedback: true,
      isVerifiedPurchase: true,
      createdAt: true,
      product: { select: { name: true, slug: true } },
    },
  });
}

/** Store-wide summary over every approved review (never filtered by rating). */
export async function getStoreReviewSummary(db: DbClient = prisma) {
  const result = await db.customerReview.aggregate({
    where: { status: "APPROVED", product: publishedProductWhere },
    _count: { _all: true },
    _avg: { rating: true },
  });
  const average = result._avg.rating;
  return {
    count: result._count._all,
    average: average === null ? null : Math.round(average * 10) / 10,
  };
}

// -----------------------------------------------------------------------------
// Invitations (verified purchases)
// -----------------------------------------------------------------------------

/**
 * One invitation per purchased product of a delivered order. Idempotent:
 * existing invitations are reused (same link), so an email retry sends the
 * same tokens. Returns the links' tokens for the email.
 */
export async function issueReviewInvitations(orderId: string, now = new Date()) {
  const [order, settings] = await Promise.all([
    prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        email: true,
        items: {
          orderBy: { createdAt: "asc" },
          select: {
            productId: true,
            productName: true,
            size: true,
            color: true,
            imageUrl: true,
            lineSubtotal: true,
            quantity: true,
          },
        },
      },
    }),
    getSetting("reviews"),
  ]);
  if (!order) return [];
  const expiresAt = new Date(now.getTime() + settings.invitationExpiryDays * 24 * 60 * 60_000);
  const seen = new Set<string>();
  const invitations = [];
  for (const item of order.items) {
    if (!item.productId || seen.has(item.productId)) continue;
    seen.add(item.productId);
    const product = await prisma.product.findFirst({
      where: { id: item.productId, ...publishedProductWhere },
      select: { id: true },
    });
    if (!product) continue;
    const invitation = await prisma.reviewInvitation.upsert({
      where: { orderId_productId: { orderId: order.id, productId: item.productId } },
      create: {
        orderId: order.id,
        productId: item.productId,
        email: order.email,
        nonce: newInvitationNonce(),
        expiresAt,
      },
      update: {},
    });
    invitations.push({
      invitation,
      item,
      token: signReviewToken(invitation.id, invitation.nonce),
    });
  }
  return invitations;
}

export type InvitationState =
  | { state: "valid"; invitation: LoadedInvitation }
  | { state: "invalid" | "expired" | "used" | "closed" | "unavailable" };

async function loadInvitation(id: string, db: DbClient = prisma) {
  return db.reviewInvitation.findUnique({
    where: { id },
    include: {
      product: { select: { id: true, name: true, slug: true } },
      order: {
        select: {
          orderNumber: true,
          status: true,
          fulfillmentStatus: true,
          addresses: { where: { type: "SHIPPING" }, select: { firstName: true, lastName: true } },
          items: { select: { productId: true, size: true, color: true, imageUrl: true } },
        },
      },
      photos: {
        where: { status: "UPLOADED", reviewId: null },
        orderBy: { createdAt: "asc" },
        select: { id: true, url: true },
      },
    },
  });
}

type LoadedInvitation = NonNullable<Awaited<ReturnType<typeof loadInvitation>>>;

/** Checks a review link: signature, single use, expiry, order still delivered, reviews open. */
export async function resolveReviewInvitation(
  token: unknown,
  { now = new Date(), db = prisma }: { now?: Date; db?: DbClient } = {},
): Promise<InvitationState> {
  const parsed = parseReviewToken(token);
  if (!parsed) return { state: "invalid" };
  const invitation = await loadInvitation(parsed.id, db);
  if (!invitation || !verifyReviewToken(parsed, invitation.nonce)) return { state: "invalid" };
  if (invitation.usedAt) return { state: "used" };
  if (invitation.expiresAt <= now) return { state: "expired" };
  const settings = await getSetting("reviews", db);
  if (!settings.acceptReviews) return { state: "closed" };
  const published = await db.product.count({
    where: { id: invitation.productId, ...publishedProductWhere },
  });
  if (invitation.order.fulfillmentStatus !== "DELIVERED" || !published) {
    return { state: "unavailable" };
  }
  return { state: "valid", invitation };
}

async function requireValidInvitation(token: unknown, db: DbClient = prisma) {
  const resolved = await resolveReviewInvitation(token, { db });
  if (resolved.state !== "valid") {
    throw new DomainError(
      resolved.state === "used" ? "CONFLICT" : "VALIDATION",
      INVITATION_MESSAGES[resolved.state],
    );
  }
  return resolved.invitation;
}

export const INVITATION_MESSAGES = {
  invalid: "This review link isn't valid. Use the link from your email.",
  expired: "This review link has expired.",
  used: "This review link has already been used. Thanks for your review!",
  closed: "Reviews are closed right now.",
  unavailable: "This product can't be reviewed right now.",
} as const;

/**
 * Submits the review for an invitation. The invitation is claimed inside the
 * same transaction (row lock + usedAt), so a link can't be used twice, even
 * by two simultaneous submissions.
 */
export async function submitInvitedReview(token: unknown, rawInput: unknown) {
  const input = reviewFormSchema.parse(rawInput);
  const parsed = parseReviewToken(token);
  if (!parsed) throw new DomainError("VALIDATION", INVITATION_MESSAGES.invalid);
  const settings = await getSetting("reviews");

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ReviewInvitation" WHERE "id" = ${parsed.id} FOR UPDATE`;
    const invitation = await requireValidInvitation(token, tx);
    const now = new Date();
    const claimed = await tx.reviewInvitation.updateMany({
      where: { id: invitation.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) throw new DomainError("CONFLICT", INVITATION_MESSAGES.used);

    const publish = settings.autoPublishVerified;
    const review = await tx.customerReview.create({
      data: {
        productId: invitation.productId,
        orderId: invitation.orderId,
        invitationId: invitation.id,
        email: invitation.email,
        authorName: input.authorName,
        rating: input.rating,
        title: input.title,
        body: input.body,
        fitFeedback: input.fitFeedback,
        isVerifiedPurchase: true,
        status: publish ? "APPROVED" : "PENDING",
        ...(publish ? { moderatedAt: now } : {}),
      },
    });
    await tx.reviewPhoto.updateMany({
      where: { invitationId: invitation.id, status: "UPLOADED", reviewId: null },
      data: { reviewId: review.id },
    });
    return { review, productSlug: invitation.product.slug, published: publish };
  });
}

// -----------------------------------------------------------------------------
// Review photos (direct, signed uploads to Cloudinary)
// -----------------------------------------------------------------------------

export function isReviewPhotoUploadEnabled() {
  return getCloudinaryConfig() !== null;
}

/** Signs one photo upload for an invitation (at most MAX_REVIEW_PHOTOS per review). */
export async function createReviewPhotoUpload(
  token: unknown,
  file: { mimeType: string; size: number },
) {
  const config = getCloudinaryConfig();
  if (!config) throw new DomainError("UNAVAILABLE", "Photo uploads aren't available right now.");
  if (!(REVIEW_PHOTO_MIME_TYPES as readonly string[]).includes(file.mimeType)) {
    throw new DomainError("VALIDATION", "Use a JPG, PNG, or WebP photo.");
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > REVIEW_PHOTO_MAX_BYTES) {
    throw new DomainError("VALIDATION", "Photos can be up to 8 MB.");
  }
  const invitation = await requireValidInvitation(token);
  const ticket = createUploadTicket(config, {
    kind: "image",
    folder: "reviews",
    formats: REVIEW_PHOTO_FORMATS,
  });
  // Reserve the slot under a lock, so parallel requests can't exceed the limit.
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ReviewInvitation" WHERE "id" = ${invitation.id} FOR UPDATE`;
    const count = await tx.reviewPhoto.count({ where: { invitationId: invitation.id } });
    if (count >= MAX_REVIEW_PHOTOS) {
      throw new DomainError("VALIDATION", `You can add up to ${MAX_REVIEW_PHOTOS} photos.`);
    }
    await tx.reviewPhoto.create({
      data: { invitationId: invitation.id, publicId: ticket.publicId },
    });
  });
  return { uploadUrl: ticket.uploadUrl, fields: ticket.fields, publicId: ticket.publicId };
}

/** Confirms an uploaded photo with Cloudinary (real type and size) before it can be attached. */
export async function confirmReviewPhoto(token: unknown, publicId: string) {
  const config = getCloudinaryConfig();
  if (!config) throw new DomainError("UNAVAILABLE", "Photo uploads aren't available right now.");
  const invitation = await requireValidInvitation(token);
  const photo = await prisma.reviewPhoto.findUnique({ where: { publicId } });
  if (!photo || photo.invitationId !== invitation.id || !isOwnPublicId(config, publicId)) {
    throw new DomainError("NOT_FOUND", "That photo isn't part of this review.");
  }
  if (photo.status === "UPLOADED") return { id: photo.id, url: photo.url! };
  const resource = await fetchResource(config, { kind: "image", publicId });
  if (!resource) throw new DomainError("NOT_FOUND", "Upload not found. Try again.");
  const format = (resource.format ?? "").toLowerCase();
  const valid =
    resource.resource_type === "image" &&
    (REVIEW_PHOTO_FORMATS as readonly string[]).includes(format) &&
    Boolean(resource.bytes) &&
    (resource.bytes ?? 0) <= REVIEW_PHOTO_MAX_BYTES;
  if (!valid) {
    await destroyResource(config, { kind: "image", publicId }).catch(() => undefined);
    await prisma.reviewPhoto.delete({ where: { id: photo.id } });
    throw new DomainError("VALIDATION", "That file isn't a JPG, PNG, or WebP photo up to 8 MB.");
  }
  const updated = await prisma.reviewPhoto.update({
    where: { id: photo.id },
    data: {
      status: "UPLOADED",
      url: resource.secure_url,
      width: resource.width ?? null,
      height: resource.height ?? null,
      bytes: resource.bytes ?? null,
      format,
    },
  });
  return { id: updated.id, url: updated.url! };
}

export async function removeReviewPhoto(token: unknown, photoId: string) {
  const invitation = await requireValidInvitation(token);
  const photo = await prisma.reviewPhoto.findUnique({ where: { id: photoId } });
  if (!photo || photo.invitationId !== invitation.id || photo.reviewId) {
    throw new DomainError("NOT_FOUND", "Photo not found.");
  }
  await prisma.reviewPhoto.delete({ where: { id: photo.id } });
  const config = getCloudinaryConfig();
  if (config) {
    await destroyResource(config, { kind: "image", publicId: photo.publicId }).catch((error) =>
      logger.error("[reviews] photo delete failed", error),
    );
  }
}

/** Deletes photos that were never attached to a review (abandoned forms). */
export async function purgeOrphanReviewPhotos(now = new Date(), db: DbClient = prisma) {
  const stale = await db.reviewPhoto.findMany({
    where: { reviewId: null, createdAt: { lt: new Date(now.getTime() - 24 * 60 * 60_000) } },
    select: { id: true, publicId: true },
    take: 100,
  });
  const config = getCloudinaryConfig();
  let purged = 0;
  for (const photo of stale) {
    try {
      if (config) await destroyResource(config, { kind: "image", publicId: photo.publicId });
      await db.reviewPhoto.delete({ where: { id: photo.id } });
      purged += 1;
    } catch (error) {
      // Keep the row so the next run tries again.
      logger.error("[reviews] orphan photo cleanup failed", error);
    }
  }
  return purged;
}

// -----------------------------------------------------------------------------
// Moderation
// -----------------------------------------------------------------------------

export type ModerationAction = "approve" | "reject" | "hide";

const ALLOWED_FROM: Record<ModerationAction, readonly ReviewStatus[]> = {
  approve: ["PENDING", "REJECTED", "HIDDEN"],
  reject: ["PENDING"],
  hide: ["APPROVED"],
};

const TARGET: Record<ModerationAction, ReviewStatus> = {
  approve: "APPROVED",
  reject: "REJECTED",
  hide: "HIDDEN",
};

/**
 * Changes the status of reviews (never their content). Returns the reviews
 * that changed with their product slugs, so the caller can refresh caches.
 */
export async function moderateReviews(input: {
  ids: string[];
  action: ModerationAction;
  note?: string;
  adminUserId: string;
}) {
  const reviews = await prisma.customerReview.findMany({
    where: { id: { in: input.ids } },
    select: { id: true, status: true, product: { select: { slug: true } } },
  });
  const changeable = reviews.filter((review) => ALLOWED_FROM[input.action].includes(review.status));
  if (changeable.length === 0) {
    throw new DomainError(
      "INVALID_TRANSITION",
      input.action === "hide"
        ? "Only published reviews can be hidden."
        : input.action === "reject"
          ? "Only pending reviews can be rejected."
          : "Nothing to approve.",
    );
  }
  const now = new Date();
  await prisma.customerReview.updateMany({
    where: { id: { in: changeable.map((review) => review.id) } },
    data: {
      status: TARGET[input.action],
      moderatedById: input.adminUserId,
      moderatedAt: now,
      moderationNote: input.note?.trim() || null,
    },
  });
  return changeable.map((review) => ({
    id: review.id,
    from: review.status,
    to: TARGET[input.action],
    productSlug: review.product.slug,
  }));
}

export async function setReviewPhotoHidden(photoId: string, hidden: boolean) {
  const photo = await prisma.reviewPhoto.findUnique({
    where: { id: photoId },
    select: { id: true, review: { select: { id: true, product: { select: { slug: true } } } } },
  });
  if (!photo?.review) throw new DomainError("NOT_FOUND", "Photo not found.");
  await prisma.reviewPhoto.update({ where: { id: photoId }, data: { hidden } });
  return { reviewId: photo.review.id, productSlug: photo.review.product.slug };
}

export const adminReviewFiltersSchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "HIDDEN"]).optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  verified: z.enum(["yes", "no"]).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export type AdminReviewFilters = z.infer<typeof adminReviewFiltersSchema>;

export async function listReviewsForAdmin(filters: AdminReviewFilters, pageSize = 20) {
  const q = filters.q;
  const where: Prisma.CustomerReviewWhereInput = {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.rating ? { rating: filters.rating } : {}),
    ...(filters.verified ? { isVerifiedPurchase: filters.verified === "yes" } : {}),
    ...(q
      ? {
          OR: [
            { product: { name: { contains: q, mode: "insensitive" } } },
            { product: { slug: { contains: q, mode: "insensitive" } } },
            { authorName: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { title: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [total, rows, counts] = await Promise.all([
    prisma.customerReview.count({ where }),
    prisma.customerReview.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        status: true,
        rating: true,
        title: true,
        body: true,
        authorName: true,
        email: true,
        fitFeedback: true,
        isVerifiedPurchase: true,
        moderationNote: true,
        moderatedAt: true,
        createdAt: true,
        product: { select: { id: true, name: true, slug: true } },
        order: { select: { id: true, orderNumber: true } },
        moderatedBy: { select: { name: true } },
        photos: {
          where: { status: "UPLOADED" },
          orderBy: { createdAt: "asc" },
          select: { id: true, url: true, hidden: true },
        },
      },
    }),
    prisma.customerReview.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  return {
    rows,
    total,
    page: filters.page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    counts: Object.fromEntries(counts.map((group) => [group.status, group._count._all])) as Partial<
      Record<ReviewStatus, number>
    >,
  };
}
