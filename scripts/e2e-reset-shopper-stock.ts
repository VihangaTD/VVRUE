/**
 * Puts the e2e shopper fixtures back in a known state before a Playwright
 * run: cancels checkouts that earlier test shoppers left open (releasing
 * their holds) and tops the variant the shopper specs buy back up to its
 * target stock through the inventory ledger. Paid test orders really sell
 * stock, so without this the variant eventually sells out. Also clears the
 * per-IP rate limits of public forms (contact, newsletter, reviews): every
 * e2e request comes from localhost, so repeated runs would hit them.
 *
 *   tsx --conditions=react-server scripts/e2e-reset-shopper-stock.ts
 *
 * Run by tests/e2e/global-setup.ts; touches only e2e shoppers' orders.
 */
import "dotenv/config";

import { prisma } from "../lib/db/prisma";
import { adjustStock } from "../lib/services/inventory";
import { cancelOrder } from "../lib/services/orders";

const SKU = "DEMO-ERT-FN-M";
const TARGET_STOCK = 30;
const E2E_SHOPPER = { startsWith: "e2e-", endsWith: "@example.com" };

async function main() {
  const open = await prisma.order.findMany({
    where: { status: "PENDING", paymentStatus: { not: "PENDING" }, email: E2E_SHOPPER },
    select: { id: true },
  });
  for (const order of open) {
    await cancelOrder({
      orderId: order.id,
      reason: "E2E cleanup",
      actor: { actorType: "SYSTEM" },
    });
  }

  await prisma.rateLimitBucket.deleteMany({
    where: {
      OR: ["contact:", "newsletter:", "review-submit:", "review-photo:"].map((prefix) => ({
        key: { startsWith: prefix },
      })),
    },
  });

  const variant = await prisma.productVariant.findUnique({
    where: { sku: SKU },
    select: { id: true, stock: true },
  });
  if (!variant) throw new Error(`E2E variant ${SKU} not found; seed the database first`);
  if (variant.stock < TARGET_STOCK) {
    await adjustStock({
      variantId: variant.id,
      delta: TARGET_STOCK - variant.stock,
      reason: "RESTOCK",
      note: "E2E suite restock",
    });
  }
  console.warn(
    `[e2e] cancelled ${open.length} open test checkout(s); ${SKU} stock ${Math.max(variant.stock, TARGET_STOCK)}`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
