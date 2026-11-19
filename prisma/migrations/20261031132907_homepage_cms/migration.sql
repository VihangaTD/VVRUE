-- AlterEnum
ALTER TYPE "HomepageSectionType" ADD VALUE 'REVIEWS';

-- AlterEnum
ALTER TYPE "NavigationMenu" ADD VALUE 'FOOTER_COMPANY';

-- AlterTable
ALTER TABLE "HomepageSection" ADD COLUMN     "mobileMediaAssetId" TEXT;

-- AlterTable
ALTER TABLE "ProductCategory" ADD COLUMN     "imageId" TEXT;

-- CreateIndex
CREATE INDEX "HomepageSection_mobileMediaAssetId_idx" ON "HomepageSection"("mobileMediaAssetId");

-- CreateIndex
CREATE INDEX "ProductCategory_imageId_idx" ON "ProductCategory"("imageId");

-- AddForeignKey
ALTER TABLE "ProductCategory" ADD CONSTRAINT "ProductCategory_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HomepageSection" ADD CONSTRAINT "HomepageSection_mobileMediaAssetId_fkey" FOREIGN KEY ("mobileMediaAssetId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
