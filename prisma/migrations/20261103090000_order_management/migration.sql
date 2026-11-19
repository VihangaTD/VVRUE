-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED');

-- AlterEnum
ALTER TYPE "FulfillmentStatus" ADD VALUE 'PACKED' AFTER 'PROCESSING';

-- AlterEnum
ALTER TYPE "ShipmentStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
ALTER TYPE "StatusKind" ADD VALUE 'SHIPMENT';

-- AlterTable
ALTER TABLE "Shipment" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "carrierCode" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "note" TEXT;

-- CreateTable
CREATE TABLE "OrderNote" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "adminUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "aggregateType" TEXT NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "processedAt" TIMESTAMP(3),
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderNote_orderId_createdAt_idx" ON "OrderNote"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "OrderNote_adminUserId_idx" ON "OrderNote"("adminUserId");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_dedupeKey_key" ON "OutboxEvent"("dedupeKey");

-- CreateIndex
CREATE INDEX "OutboxEvent_status_availableAt_idx" ON "OutboxEvent"("status", "availableAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_orderId_idx" ON "OutboxEvent"("orderId");

-- CreateIndex
CREATE INDEX "OutboxEvent_type_idx" ON "OutboxEvent"("type");

-- CreateIndex
CREATE INDEX "Shipment_createdById_idx" ON "Shipment"("createdById");

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_adminUserId_fkey" FOREIGN KEY ("adminUserId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Move the old single internal-note text into OrderNote rows (one per order), then drop it.
INSERT INTO "OrderNote" ("id", "orderId", "body", "createdAt")
SELECT 'note_' || md5(random()::text || "id"), "id", "internalNote", "updatedAt"
FROM "Order"
WHERE "internalNote" IS NOT NULL AND btrim("internalNote") <> '';

ALTER TABLE "Order" DROP COLUMN "internalNote";

-- Order lines are a price snapshot taken at purchase: refuse any change to
-- what the customer was charged, whatever code path tries it.
CREATE OR REPLACE FUNCTION "order_item_prices_immutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."unitPrice" IS DISTINCT FROM OLD."unitPrice"
    OR NEW."compareAtPrice" IS DISTINCT FROM OLD."compareAtPrice"
    OR NEW."quantity" IS DISTINCT FROM OLD."quantity"
    OR NEW."lineSubtotal" IS DISTINCT FROM OLD."lineSubtotal"
    OR NEW."discountTotal" IS DISTINCT FROM OLD."discountTotal"
    OR NEW."lineTotal" IS DISTINCT FROM OLD."lineTotal" THEN
    RAISE EXCEPTION 'Order item prices are immutable (order item %)', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "OrderItem_prices_immutable"
BEFORE UPDATE ON "OrderItem"
FOR EACH ROW EXECUTE FUNCTION "order_item_prices_immutable"();

-- Attempts never go negative.
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_attempts_check" CHECK ("attempts" >= 0);

