-- CreateEnum
CREATE TYPE "ReviewPhotoStatus" AS ENUM ('PENDING', 'UPLOADED');

-- AlterEnum
ALTER TYPE "ReviewStatus" ADD VALUE 'HIDDEN';

-- AlterTable
ALTER TABLE "CustomerReview" ADD COLUMN     "invitationId" TEXT,
ADD COLUMN     "moderationNote" TEXT;

-- AlterTable
ALTER TABLE "NewsletterSubscriber" ADD COLUMN     "consentVersion" TEXT,
ADD COLUMN     "ipHash" TEXT;

-- CreateTable
CREATE TABLE "ReviewInvitation" (
    "id" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewPhoto" (
    "id" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "reviewId" TEXT,
    "publicId" TEXT NOT NULL,
    "status" "ReviewPhotoStatus" NOT NULL DEFAULT 'PENDING',
    "url" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "bytes" INTEGER,
    "format" TEXT,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReviewInvitation_expiresAt_idx" ON "ReviewInvitation"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewInvitation_orderId_productId_key" ON "ReviewInvitation"("orderId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewPhoto_publicId_key" ON "ReviewPhoto"("publicId");

-- CreateIndex
CREATE INDEX "ReviewPhoto_invitationId_idx" ON "ReviewPhoto"("invitationId");

-- CreateIndex
CREATE INDEX "ReviewPhoto_reviewId_idx" ON "ReviewPhoto"("reviewId");

-- CreateIndex
CREATE INDEX "ReviewPhoto_status_createdAt_idx" ON "ReviewPhoto"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerReview_invitationId_key" ON "CustomerReview"("invitationId");

-- CreateIndex
CREATE INDEX "CustomerReview_productId_status_rating_idx" ON "CustomerReview"("productId", "status", "rating");

-- CreateIndex
CREATE INDEX "CustomerReview_status_createdAt_idx" ON "CustomerReview"("status", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "CustomerReview" ADD CONSTRAINT "CustomerReview_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "ReviewInvitation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewInvitation" ADD CONSTRAINT "ReviewInvitation_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewInvitation" ADD CONSTRAINT "ReviewInvitation_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewPhoto" ADD CONSTRAINT "ReviewPhoto_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "ReviewInvitation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewPhoto" ADD CONSTRAINT "ReviewPhoto_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "CustomerReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- What a customer wrote can't be changed afterwards, by anyone: moderation
-- only changes status (approve, reject, hide). Prevents fabricated ratings.
CREATE OR REPLACE FUNCTION "customer_review_content_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."rating" IS DISTINCT FROM OLD."rating"
    OR NEW."title" IS DISTINCT FROM OLD."title"
    OR NEW."body" IS DISTINCT FROM OLD."body"
    OR NEW."authorName" IS DISTINCT FROM OLD."authorName"
    OR NEW."email" IS DISTINCT FROM OLD."email"
    OR NEW."productId" IS DISTINCT FROM OLD."productId"
    OR NEW."fitFeedback" IS DISTINCT FROM OLD."fitFeedback"
    OR NEW."isVerifiedPurchase" IS DISTINCT FROM OLD."isVerifiedPurchase"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Review content is immutable (review %)', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CustomerReview_content_immutable"
BEFORE UPDATE ON "CustomerReview"
FOR EACH ROW EXECUTE FUNCTION "customer_review_content_immutable"();

