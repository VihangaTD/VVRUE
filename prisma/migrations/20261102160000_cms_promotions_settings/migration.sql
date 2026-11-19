-- CreateEnum
CREATE TYPE "DiscountScope" AS ENUM ('ORDER', 'PRODUCTS', 'COLLECTIONS');

-- CreateEnum
CREATE TYPE "PromotionScope" AS ENUM ('ALL', 'PRODUCTS', 'COLLECTIONS');

-- AlterEnum
ALTER TYPE "HomepageSectionType" ADD VALUE 'COLLECTION_GRID';

-- AlterTable: each page's Markdown body becomes its first typed block.
ALTER TABLE "ContentPage"
ADD COLUMN     "blocks" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "draft" JSONB,
ADD COLUMN     "draftUpdatedAt" TIMESTAMP(3);

UPDATE "ContentPage"
SET "blocks" = jsonb_build_array(jsonb_build_object('type', 'markdown', 'body', "body"))
WHERE btrim("body") <> '';

ALTER TABLE "ContentPage" DROP COLUMN "body";

-- AlterTable
ALTER TABLE "Discount" ADD COLUMN     "appliesTo" "DiscountScope" NOT NULL DEFAULT 'ORDER',
ADD COLUMN     "excludeSaleItems" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "firstOrderOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "maxDiscountAmount" INTEGER;

-- AlterTable
ALTER TABLE "PromotionCampaign" ADD COLUMN     "appliesTo" "PromotionScope" NOT NULL DEFAULT 'PRODUCTS';

-- CreateTable
CREATE TABLE "DiscountProduct" (
    "discountId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,

    CONSTRAINT "DiscountProduct_pkey" PRIMARY KEY ("discountId","productId")
);

-- CreateTable
CREATE TABLE "DiscountCollection" (
    "discountId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,

    CONSTRAINT "DiscountCollection_pkey" PRIMARY KEY ("discountId","collectionId")
);

-- CreateTable
CREATE TABLE "PromotionCollection" (
    "campaignId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,

    CONSTRAINT "PromotionCollection_pkey" PRIMARY KEY ("campaignId","collectionId")
);

-- CreateTable
CREATE TABLE "ContentDocument" (
    "key" TEXT NOT NULL,
    "draft" JSONB,
    "draftUpdatedAt" TIMESTAMP(3),
    "draftUpdatedById" TEXT,
    "published" JSONB,
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentDocument_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ContentRevision" (
    "id" TEXT NOT NULL,
    "documentKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "publishedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DiscountProduct_productId_idx" ON "DiscountProduct"("productId");

-- CreateIndex
CREATE INDEX "DiscountCollection_collectionId_idx" ON "DiscountCollection"("collectionId");

-- CreateIndex
CREATE INDEX "PromotionCollection_collectionId_idx" ON "PromotionCollection"("collectionId");

-- CreateIndex
CREATE INDEX "ContentDocument_draftUpdatedById_idx" ON "ContentDocument"("draftUpdatedById");

-- CreateIndex
CREATE INDEX "ContentDocument_publishedById_idx" ON "ContentDocument"("publishedById");

-- CreateIndex
CREATE INDEX "ContentRevision_publishedById_idx" ON "ContentRevision"("publishedById");

-- CreateIndex
CREATE UNIQUE INDEX "ContentRevision_documentKey_version_key" ON "ContentRevision"("documentKey", "version");

-- AddForeignKey
ALTER TABLE "DiscountProduct" ADD CONSTRAINT "DiscountProduct_discountId_fkey" FOREIGN KEY ("discountId") REFERENCES "Discount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountProduct" ADD CONSTRAINT "DiscountProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountCollection" ADD CONSTRAINT "DiscountCollection_discountId_fkey" FOREIGN KEY ("discountId") REFERENCES "Discount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountCollection" ADD CONSTRAINT "DiscountCollection_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromotionCollection" ADD CONSTRAINT "PromotionCollection_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "PromotionCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromotionCollection" ADD CONSTRAINT "PromotionCollection_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_draftUpdatedById_fkey" FOREIGN KEY ("draftUpdatedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRevision" ADD CONSTRAINT "ContentRevision_documentKey_fkey" FOREIGN KEY ("documentKey") REFERENCES "ContentDocument"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRevision" ADD CONSTRAINT "ContentRevision_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity rules the Prisma schema can't express.
ALTER TABLE "Discount"
  ADD CONSTRAINT "Discount_maxDiscountAmount_positive" CHECK ("maxDiscountAmount" IS NULL OR "maxDiscountAmount" > 0);

ALTER TABLE "ContentPage"
  ADD CONSTRAINT "ContentPage_blocks_array" CHECK (jsonb_typeof("blocks") = 'array');

ALTER TABLE "ContentRevision"
  ADD CONSTRAINT "ContentRevision_version_positive" CHECK ("version" > 0);
