import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient, TransactionClient } from "@/lib/db/types";
import type {
  InventoryAdjustmentReason,
  InventoryReservationStatus,
} from "@/lib/generated/prisma/enums";
import { DomainError } from "@/lib/services/errors";

/**
 * Stock model
 *   stock         – units on hand (ledgered in InventoryAdjustment)
 *   reservedStock – units held by unpaid orders (rows in InventoryReservation)
 *   available     – stock - reservedStock
 *
 * All changes use single conditional UPDATE statements so concurrent
 * checkouts can never oversell, and DB CHECK constraints back them up.
 */

export type StockLine = { variantId: string; quantity: number };

export async function getAvailability(
  variantIds: readonly string[],
  db: DbClient = prisma,
): Promise<Map<string, number>> {
  const rows = await db.productVariant.findMany({
    where: { id: { in: [...variantIds] } },
    select: { id: true, stock: true, reservedStock: true },
  });
  return new Map(rows.map((row) => [row.id, Math.max(0, row.stock - row.reservedStock)]));
}

/** Merges duplicate variants and sorts by id so row locks are taken in a stable order. */
function normalizeLines(lines: readonly StockLine[]): StockLine[] {
  const merged = new Map<string, number>();
  for (const line of lines) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw new DomainError("VALIDATION", "Quantity must be a positive whole number");
    }
    merged.set(line.variantId, (merged.get(line.variantId) ?? 0) + line.quantity);
  }
  return [...merged]
    .map(([variantId, quantity]) => ({ variantId, quantity }))
    .sort((a, b) => a.variantId.localeCompare(b.variantId));
}

type AdjustInput = {
  variantId: string;
  delta: number;
  reason: InventoryAdjustmentReason;
  note?: string;
  orderId?: string;
  adminUserId?: string;
};

/**
 * Changes on-hand stock and writes the ledger row atomically. Fails if the
 * result would drop below zero or below currently reserved units.
 */
export async function adjustStock(input: AdjustInput, db: DbClient = prisma) {
  if (!Number.isSafeInteger(input.delta) || input.delta === 0) {
    throw new DomainError("VALIDATION", "Adjustment must be a non-zero whole number");
  }
  const run = async (tx: TransactionClient) => {
    const rows = await tx.$queryRaw<Array<{ stock: number }>>`
      UPDATE "ProductVariant"
      SET "stock" = "stock" + ${input.delta}, "updatedAt" = NOW()
      WHERE "id" = ${input.variantId} AND "stock" + ${input.delta} >= "reservedStock"
      RETURNING "stock"`;
    const updated = rows[0];
    if (!updated) {
      const exists = await tx.productVariant.count({ where: { id: input.variantId } });
      if (!exists) throw new DomainError("NOT_FOUND", "Variant not found");
      throw new DomainError("CONFLICT", "Adjustment would drop stock below reserved units", {
        variantId: input.variantId,
      });
    }
    return tx.inventoryAdjustment.create({
      data: {
        variantId: input.variantId,
        delta: input.delta,
        stockAfter: updated.stock,
        reason: input.reason,
        note: input.note,
        orderId: input.orderId,
        adminUserId: input.adminUserId,
      },
    });
  };
  return "$transaction" in db ? db.$transaction(run) : run(db);
}

/**
 * Holds stock for an unpaid order. Throws OUT_OF_STOCK (and the caller's
 * transaction rolls back every earlier hold) if any line cannot be covered.
 */
export async function reserveStock(
  tx: TransactionClient,
  params: { orderId?: string; cartId?: string; lines: readonly StockLine[]; expiresAt: Date },
) {
  for (const line of normalizeLines(params.lines)) {
    const updated = await tx.$executeRaw`
      UPDATE "ProductVariant"
      SET "reservedStock" = "reservedStock" + ${line.quantity}, "updatedAt" = NOW()
      WHERE "id" = ${line.variantId}
        AND "isActive" = true
        AND "stock" - "reservedStock" >= ${line.quantity}`;
    if (updated !== 1) {
      throw new DomainError("OUT_OF_STOCK", "Not enough stock for one or more items", {
        variantId: line.variantId,
        requested: line.quantity,
      });
    }
    await tx.inventoryReservation.create({
      data: {
        variantId: line.variantId,
        quantity: line.quantity,
        orderId: params.orderId,
        cartId: params.cartId,
        expiresAt: params.expiresAt,
      },
    });
  }
}

/** Converts an order's active holds into sales: stock and reservedStock both drop. */
export async function consumeOrderReservations(tx: TransactionClient, orderId: string) {
  const reservations = await tx.inventoryReservation.findMany({
    where: { orderId, status: "ACTIVE" },
    orderBy: { variantId: "asc" },
  });
  for (const reservation of reservations) {
    const rows = await tx.$queryRaw<Array<{ stock: number }>>`
      UPDATE "ProductVariant"
      SET "stock" = "stock" - ${reservation.quantity},
          "reservedStock" = "reservedStock" - ${reservation.quantity},
          "updatedAt" = NOW()
      WHERE "id" = ${reservation.variantId}
      RETURNING "stock"`;
    await tx.inventoryAdjustment.create({
      data: {
        variantId: reservation.variantId,
        delta: -reservation.quantity,
        stockAfter: rows[0]?.stock ?? 0,
        reason: "SALE",
        orderId,
      },
    });
  }
  await tx.inventoryReservation.updateMany({
    where: { orderId, status: "ACTIVE" },
    data: { status: "CONSUMED", releasedAt: new Date() },
  });
  return reservations.length;
}

/** Returns held units to available stock (cancelled or expired checkout). */
export async function releaseOrderReservations(
  tx: TransactionClient,
  orderId: string,
  status: Extract<InventoryReservationStatus, "RELEASED" | "EXPIRED"> = "RELEASED",
) {
  const reservations = await tx.inventoryReservation.findMany({
    where: { orderId, status: "ACTIVE" },
    orderBy: { variantId: "asc" },
  });
  for (const reservation of reservations) {
    await tx.$executeRaw`
      UPDATE "ProductVariant"
      SET "reservedStock" = "reservedStock" - ${reservation.quantity}, "updatedAt" = NOW()
      WHERE "id" = ${reservation.variantId}`;
  }
  await tx.inventoryReservation.updateMany({
    where: { orderId, status: "ACTIVE" },
    data: { status, releasedAt: new Date() },
  });
  return reservations.length;
}

/**
 * Sells directly from available stock with no prior hold (e.g. a payment that
 * arrives after the checkout expired). All-or-nothing: rows are locked first,
 * and nothing changes unless every line is available.
 */
export async function sellWithoutReservation(
  tx: TransactionClient,
  orderId: string,
  lines: readonly StockLine[],
): Promise<boolean> {
  const normalized = normalizeLines(lines);
  const ids = normalized.map((line) => line.variantId);
  const locked = await tx.$queryRaw<Array<{ id: string; stock: number; reservedStock: number }>>`
    SELECT "id", "stock", "reservedStock" FROM "ProductVariant"
    WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
  const byId = new Map(locked.map((row) => [row.id, row]));
  const sufficient = normalized.every((line) => {
    const row = byId.get(line.variantId);
    return row !== undefined && row.stock - row.reservedStock >= line.quantity;
  });
  if (!sufficient) return false;

  for (const line of normalized) {
    const rows = await tx.$queryRaw<Array<{ stock: number }>>`
      UPDATE "ProductVariant" SET "stock" = "stock" - ${line.quantity}, "updatedAt" = NOW()
      WHERE "id" = ${line.variantId} RETURNING "stock"`;
    await tx.inventoryAdjustment.create({
      data: {
        variantId: line.variantId,
        delta: -line.quantity,
        stockAfter: rows[0]?.stock ?? 0,
        reason: "SALE",
        orderId,
        note: "Sold without reservation (late payment)",
      },
    });
  }
  return true;
}

/** Puts sold units back on hand (cancelled-after-payment or returned order). */
export async function restockOrderItems(
  tx: TransactionClient,
  orderId: string,
  reason: Extract<InventoryAdjustmentReason, "CANCELLATION" | "RETURN">,
  adminUserId?: string,
) {
  const items = await tx.orderItem.findMany({
    where: { orderId, variantId: { not: null } },
    select: { variantId: true, quantity: true },
  });
  for (const item of items) {
    if (!item.variantId) continue;
    await adjustStock(
      { variantId: item.variantId, delta: item.quantity, reason, orderId, adminUserId },
      tx,
    );
  }
}

/** Expires stale cart-level holds (order-level holds expire with their order). */
export async function expireCartReservations(now = new Date(), db = prisma) {
  return db.$transaction(async (tx) => {
    const stale = await tx.inventoryReservation.findMany({
      where: { status: "ACTIVE", orderId: null, expiresAt: { lt: now } },
    });
    for (const reservation of stale) {
      await tx.$executeRaw`
        UPDATE "ProductVariant"
        SET "reservedStock" = "reservedStock" - ${reservation.quantity}, "updatedAt" = NOW()
        WHERE "id" = ${reservation.variantId}`;
    }
    await tx.inventoryReservation.updateMany({
      where: { id: { in: stale.map((reservation) => reservation.id) } },
      data: { status: "EXPIRED", releasedAt: now },
    });
    return stale.length;
  });
}
