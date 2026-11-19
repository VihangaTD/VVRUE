-- CreateEnum
CREATE TYPE "MediaStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- AlterTable
ALTER TABLE "MediaAsset" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "originalFilename" TEXT,
ADD COLUMN     "status" "MediaStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "version" INTEGER;

-- CreateIndex
CREATE INDEX "MediaAsset_status_createdAt_idx" ON "MediaAsset"("status", "createdAt" DESC);
