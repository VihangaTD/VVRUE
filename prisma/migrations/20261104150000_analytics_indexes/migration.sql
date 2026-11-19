-- CreateIndex
CREATE INDEX "Order_currency_paidAt_idx" ON "Order"("currency", "paidAt");

-- CreateIndex
CREATE INDEX "Refund_status_processedAt_idx" ON "Refund"("status", "processedAt");

