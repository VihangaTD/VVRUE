-- Immutable wrapper so tags can feed a generated column (array_to_string is only STABLE).
CREATE OR REPLACE FUNCTION vv_immutable_array_to_string(text[])
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$ SELECT array_to_string($1, ' ') $$;

-- AlterTable
ALTER TABLE "Product"
  ADD COLUMN "unitsSold" INTEGER NOT NULL DEFAULT 0,
  -- Weighted search document: name (A) > tags (B) > short description (C) > description (D).
  ADD COLUMN "search_vector" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce("name", '')), 'A') ||
    setweight(to_tsvector('english', vv_immutable_array_to_string("tags")), 'B') ||
    setweight(to_tsvector('english', coalesce("shortDescription", '')), 'C') ||
    setweight(to_tsvector('english', coalesce("description", '')), 'D')
  ) STORED;

ALTER TABLE "Product" ADD CONSTRAINT "Product_unitsSold_nonnegative" CHECK ("unitsSold" >= 0);

-- Backfill from paid orders (net of cancellations) placed before this migration.
UPDATE "Product" p
SET "unitsSold" = sold.units
FROM (
  SELECT oi."productId", SUM(oi."quantity")::int AS units
  FROM "OrderItem" oi
  JOIN "Order" o ON o."id" = oi."orderId"
  WHERE oi."productId" IS NOT NULL
    AND o."paymentStatus" IN ('PAID', 'PARTIALLY_REFUNDED')
    AND o."status" <> 'CANCELLED'
  GROUP BY oi."productId"
) sold
WHERE sold."productId" = p."id";

-- CreateIndex
CREATE INDEX "Product_unitsSold_idx" ON "Product"("unitsSold" DESC);

-- CreateIndex
CREATE INDEX "Product_search_vector_idx" ON "Product" USING GIN ("search_vector");
