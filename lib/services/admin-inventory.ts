import "server-only";

import { prisma } from "@/lib/db/prisma";
import type { DbClient, TransactionClient } from "@/lib/db/types";
import { Prisma } from "@/lib/generated/prisma/client";
import type { InventoryAdjustmentReason } from "@/lib/generated/prisma/enums";
import { INVENTORY_EXPORT_HEADERS, parseCsv, toCsv } from "@/lib/inventory/csv";
import { DomainError } from "@/lib/services/errors";
import { adjustStock } from "@/lib/services/inventory";

export type InventoryFilters = {
  q?: string;
  stock?: "" | "low" | "out" | "in";
  includeInactive?: boolean;
  page?: number;
  pageSize?: number;
};

export type InventoryRow = {
  id: string;
  sku: string;
  color: string;
  colorHex: string | null;
  size: string;
  stock: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  isActive: boolean;
  productId: string;
  productName: string;
  productStatus: "DRAFT" | "PUBLISHED" | "ARCHIVED";
};

/** Every variant with its quantities (on hand, held by checkouts, available). */
export async function listInventory(filters: InventoryFilters, db: DbClient = prisma) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, filters.pageSize ?? 50));
  const q = filters.q?.trim();
  const conditions: Prisma.Sql[] = [];
  if (!filters.includeInactive)
    conditions.push(Prisma.sql`v."isActive" AND p."status" <> 'ARCHIVED'`);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
    conditions.push(
      Prisma.sql`(v."sku" ILIKE ${like} OR p."name" ILIKE ${like} OR v."color" ILIKE ${like})`,
    );
  }
  if (filters.stock === "out") conditions.push(Prisma.sql`(v."stock" - v."reservedStock") <= 0`);
  if (filters.stock === "low") {
    conditions.push(
      Prisma.sql`(v."stock" - v."reservedStock") > 0 AND (v."stock" - v."reservedStock") <= v."lowStockThreshold"`,
    );
  }
  if (filters.stock === "in")
    conditions.push(Prisma.sql`(v."stock" - v."reservedStock") > v."lowStockThreshold"`);
  const where = conditions.length
    ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
    : Prisma.empty;

  const [countRows, rows] = await Promise.all([
    db.$queryRaw<Array<{ count: bigint | number }>>`
      SELECT COUNT(*) AS "count" FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId" ${where}`,
    db.$queryRaw<Array<Omit<InventoryRow, "available">>>`
      SELECT v."id", v."sku", v."color", v."colorHex", v."size", v."stock",
             v."reservedStock" AS "reserved", v."lowStockThreshold", v."isActive",
             p."id" AS "productId", p."name" AS "productName", p."status"::text AS "productStatus"
      FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
      ${where}
      ORDER BY p."name" ASC, v."position" ASC, v."id" ASC
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
  ]);
  const total = Number(countRows[0]?.count ?? 0);
  return {
    rows: rows.map((row) => ({ ...row, available: Math.max(0, row.stock - row.reserved) })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export type AdjustInput = {
  variantId: string;
  mode: "add" | "remove" | "set";
  quantity: number;
  reason: InventoryAdjustmentReason;
  note?: string;
  adminUserId: string | null;
};

/**
 * Manual stock change with a reason, ledgered. "Set" is computed against the
 * locked current value so concurrent sales can't be overwritten.
 */
export async function adjustInventory(input: AdjustInput, db: typeof prisma = prisma) {
  return db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<Array<{ stock: number; reservedStock: number; sku: string }>>`
      SELECT "stock", "reservedStock", "sku" FROM "ProductVariant" WHERE "id" = ${input.variantId} FOR UPDATE`;
    if (!row) throw new DomainError("NOT_FOUND", "Variant not found");
    const delta =
      input.mode === "add"
        ? input.quantity
        : input.mode === "remove"
          ? -input.quantity
          : input.quantity - row.stock;
    if (delta === 0)
      throw new DomainError("VALIDATION", "That's the current stock level; nothing to change.", {
        field: "quantity",
      });
    const next = row.stock + delta;
    if (next < 0) {
      throw new DomainError("VALIDATION", `Only ${row.stock} on hand; stock can't go below zero.`, {
        field: "quantity",
      });
    }
    if (next < row.reservedStock) {
      throw new DomainError(
        "VALIDATION",
        `${row.reservedStock} units are held by open checkouts; stock can't go below that.`,
        {
          field: "quantity",
        },
      );
    }
    const adjustment = await adjustStock(
      {
        variantId: input.variantId,
        delta,
        reason: input.reason,
        note: input.note,
        adminUserId: input.adminUserId ?? undefined,
      },
      tx,
    );
    return { sku: row.sku, before: row.stock, after: adjustment.stockAfter, delta };
  });
}

export async function updateLowStockThreshold(
  variantId: string,
  threshold: number,
  db: DbClient = prisma,
) {
  const before = await db.productVariant.findUnique({
    where: { id: variantId },
    select: { lowStockThreshold: true, sku: true },
  });
  if (!before) throw new DomainError("NOT_FOUND", "Variant not found");
  await db.productVariant.update({
    where: { id: variantId },
    data: { lowStockThreshold: threshold },
  });
  return { sku: before.sku, before: before.lowStockThreshold, after: threshold };
}

/** The stock ledger: manual changes, sales from paid orders, cancellations, and returns. */
export async function listAdjustments(
  {
    variantId,
    reason,
    page = 1,
    pageSize = 50,
  }: { variantId?: string; reason?: InventoryAdjustmentReason; page?: number; pageSize?: number },
  db: DbClient = prisma,
) {
  const where: Prisma.InventoryAdjustmentWhereInput = {
    ...(variantId ? { variantId } : {}),
    ...(reason ? { reason } : {}),
  };
  const [total, rows] = await Promise.all([
    db.inventoryAdjustment.count({ where }),
    db.inventoryAdjustment.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        variant: {
          select: {
            sku: true,
            color: true,
            size: true,
            product: { select: { id: true, name: true } },
          },
        },
        order: { select: { orderNumber: true } },
        adminUser: { select: { name: true } },
      },
    }),
  ]);
  return {
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    rows: rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      reason: row.reason,
      delta: row.delta,
      stockAfter: row.stockAfter,
      note: row.note,
      sku: row.variant.sku,
      variant: `${row.variant.color} / ${row.variant.size}`,
      productId: row.variant.product.id,
      productName: row.variant.product.name,
      orderNumber: row.order?.orderNumber ?? null,
      admin: row.adminUser?.name ?? null,
    })),
  };
}

// -----------------------------------------------------------------------------
// CSV export / import
// -----------------------------------------------------------------------------

export async function exportInventoryCsv(db: DbClient = prisma) {
  const variants = await db.productVariant.findMany({
    orderBy: [{ product: { name: "asc" } }, { position: "asc" }],
    select: {
      sku: true,
      color: true,
      size: true,
      stock: true,
      reservedStock: true,
      lowStockThreshold: true,
      isActive: true,
      product: { select: { name: true, status: true } },
    },
  });
  return toCsv([
    [...INVENTORY_EXPORT_HEADERS],
    ...variants.map((variant) => [
      variant.sku,
      variant.product.name,
      variant.color,
      variant.size,
      variant.product.status.toLowerCase(),
      variant.isActive ? "yes" : "no",
      variant.stock,
      variant.reservedStock,
      Math.max(0, variant.stock - variant.reservedStock),
      variant.lowStockThreshold,
    ]),
  ]);
}

export const IMPORT_LIMITS = { maxBytes: 1024 * 1024, maxRows: 5000 } as const;

type ParsedImportRow = {
  line: number;
  sku: string;
  stock: number | null;
  adjust: number | null;
  threshold: number | null;
};

export type ImportIssue = { line: number; sku?: string; message: string };

export type ImportChange = {
  line: number;
  variantId: string;
  sku: string;
  label: string;
  currentStock: number;
  newStock: number;
  delta: number;
  currentThreshold: number;
  newThreshold: number;
};

export type ImportPlan = {
  changes: ImportChange[];
  errors: ImportIssue[];
  unchanged: number;
  rows: number;
};

function parseInteger(value: string, { signed }: { signed: boolean }): number | null | "invalid" {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const pattern = signed ? /^[+-]?\d{1,6}$/ : /^\d{1,6}$/;
  if (!pattern.test(trimmed)) return "invalid";
  return Number(trimmed);
}

/**
 * Reads an inventory CSV. Recognised columns (case-insensitive): `sku`
 * (required), plus `stock` (absolute on-hand count) or `adjust` (signed
 * change), and/or `low_stock_threshold`. Other columns, like those in the
 * export, are ignored, so an edited export can be imported back.
 */
export function parseInventoryCsv(text: string): {
  rows: ParsedImportRow[];
  errors: ImportIssue[];
} {
  if (text.length > IMPORT_LIMITS.maxBytes) {
    return { rows: [], errors: [{ line: 0, message: "File is larger than 1 MB." }] };
  }
  let table: string[][];
  try {
    table = parseCsv(text);
  } catch (error) {
    return {
      rows: [],
      errors: [{ line: 0, message: error instanceof Error ? error.message : "Unreadable CSV" }],
    };
  }
  const [header, ...body] = table;
  if (!header) return { rows: [], errors: [{ line: 0, message: "The file is empty." }] };
  const columns = header.map((cell) =>
    cell
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_"),
  );
  const col = (name: string) => columns.indexOf(name);
  const skuIndex = col("sku");
  const stockIndex = col("stock");
  const adjustIndex = col("adjust");
  const thresholdIndex = col("low_stock_threshold");
  if (skuIndex < 0) return { rows: [], errors: [{ line: 1, message: 'Missing a "sku" column.' }] };
  if (stockIndex < 0 && adjustIndex < 0 && thresholdIndex < 0) {
    return {
      rows: [],
      errors: [{ line: 1, message: 'Add a "stock", "adjust", or "low_stock_threshold" column.' }],
    };
  }
  if (body.length > IMPORT_LIMITS.maxRows) {
    return {
      rows: [],
      errors: [{ line: 0, message: `Up to ${IMPORT_LIMITS.maxRows} rows per import.` }],
    };
  }

  const rows: ParsedImportRow[] = [];
  const errors: ImportIssue[] = [];
  const seen = new Map<string, number>();
  body.forEach((cells, index) => {
    const line = index + 2;
    const sku = (cells[skuIndex] ?? "").trim().toUpperCase();
    if (!sku) {
      errors.push({ line, message: "SKU is empty." });
      return;
    }
    if (seen.has(sku)) {
      errors.push({ line, sku, message: `Duplicate SKU (also on line ${seen.get(sku)}).` });
      return;
    }
    seen.set(sku, line);
    const stock = stockIndex >= 0 ? parseInteger(cells[stockIndex] ?? "", { signed: false }) : null;
    const adjust =
      adjustIndex >= 0 ? parseInteger(cells[adjustIndex] ?? "", { signed: true }) : null;
    const threshold =
      thresholdIndex >= 0 ? parseInteger(cells[thresholdIndex] ?? "", { signed: false }) : null;
    if (stock === "invalid")
      return void errors.push({ line, sku, message: "Stock must be a whole number of 0 or more." });
    if (adjust === "invalid")
      return void errors.push({
        line,
        sku,
        message: "Adjust must be a whole number like 5 or -2.",
      });
    if (threshold === "invalid")
      return void errors.push({
        line,
        sku,
        message: "Low-stock threshold must be a whole number of 0 or more.",
      });
    if (stock !== null && adjust !== null)
      return void errors.push({ line, sku, message: "Use either stock or adjust, not both." });
    if (threshold !== null && threshold > 10_000)
      return void errors.push({ line, sku, message: "Low-stock threshold is too high." });
    rows.push({ line, sku, stock, adjust, threshold });
  });
  return { rows, errors };
}

/** Matches parsed rows to variants and works out every change (no writes). */
async function planImport(
  rows: ParsedImportRow[],
  db: DbClient,
  lock: boolean,
): Promise<Omit<ImportPlan, "rows">> {
  const skus = rows.map((row) => row.sku);
  const variants = lock
    ? await db.$queryRaw<
        Array<{
          id: string;
          sku: string;
          stock: number;
          reservedStock: number;
          lowStockThreshold: number;
          color: string;
          size: string;
          productName: string;
        }>
      >`
        SELECT v."id", v."sku", v."stock", v."reservedStock", v."lowStockThreshold", v."color", v."size", p."name" AS "productName"
        FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
        WHERE v."sku" = ANY(${skus}) ORDER BY v."id" FOR UPDATE OF v`
    : (
        await db.productVariant.findMany({
          where: { sku: { in: skus } },
          select: {
            id: true,
            sku: true,
            stock: true,
            reservedStock: true,
            lowStockThreshold: true,
            color: true,
            size: true,
            product: { select: { name: true } },
          },
        })
      ).map(({ product, ...variant }) => ({ ...variant, productName: product.name }));
  const bySku = new Map(variants.map((variant) => [variant.sku, variant]));

  const changes: ImportChange[] = [];
  const errors: ImportIssue[] = [];
  let unchanged = 0;
  for (const row of rows) {
    const variant = bySku.get(row.sku);
    if (!variant) {
      errors.push({ line: row.line, sku: row.sku, message: "Unknown SKU." });
      continue;
    }
    const newStock =
      row.stock ?? (row.adjust !== null ? variant.stock + row.adjust : variant.stock);
    if (newStock < 0) {
      errors.push({
        line: row.line,
        sku: row.sku,
        message: `Would make stock negative (${variant.stock} on hand).`,
      });
      continue;
    }
    if (newStock < variant.reservedStock) {
      errors.push({
        line: row.line,
        sku: row.sku,
        message: `${variant.reservedStock} units are held by open checkouts; stock can't go below that.`,
      });
      continue;
    }
    const newThreshold = row.threshold ?? variant.lowStockThreshold;
    if (newStock === variant.stock && newThreshold === variant.lowStockThreshold) {
      unchanged += 1;
      continue;
    }
    changes.push({
      line: row.line,
      variantId: variant.id,
      sku: variant.sku,
      label: `${variant.productName} · ${variant.color} / ${variant.size}`,
      currentStock: variant.stock,
      newStock,
      delta: newStock - variant.stock,
      currentThreshold: variant.lowStockThreshold,
      newThreshold,
    });
  }
  return { changes, errors, unchanged };
}

/** Dry run: parses and validates the file against current stock. */
export async function previewInventoryImport(
  text: string,
  db: DbClient = prisma,
): Promise<ImportPlan> {
  const parsed = parseInventoryCsv(text);
  const plan =
    parsed.rows.length > 0
      ? await planImport(parsed.rows, db, false)
      : { changes: [], errors: [], unchanged: 0 };
  return {
    ...plan,
    errors: [...parsed.errors, ...plan.errors].sort((a, b) => a.line - b.line),
    rows: parsed.rows.length + parsed.errors.filter((error) => error.line > 1).length,
  };
}

/**
 * Applies a CSV import atomically: rows are re-validated against locked,
 * current values, and nothing is written unless every row is valid.
 */
export async function applyInventoryImport(
  text: string,
  {
    reason,
    note,
    adminUserId,
  }: { reason: "RESTOCK" | "CORRECTION"; note?: string; adminUserId: string | null },
  db: typeof prisma = prisma,
) {
  const parsed = parseInventoryCsv(text);
  if (parsed.errors.length > 0) {
    throw new DomainError(
      "VALIDATION",
      "The file has errors. Preview it again and fix them first.",
      { errors: parsed.errors },
    );
  }
  return db.$transaction(
    async (tx: TransactionClient) => {
      const plan = await planImport(parsed.rows, tx, true);
      if (plan.errors.length > 0) {
        throw new DomainError(
          "VALIDATION",
          "Stock changed since the preview. Preview the file again.",
          { errors: plan.errors },
        );
      }
      for (const change of plan.changes) {
        if (change.delta !== 0) {
          await adjustStock(
            {
              variantId: change.variantId,
              delta: change.delta,
              reason,
              note: `CSV import${note ? `: ${note}` : ""}`.slice(0, 300),
              adminUserId: adminUserId ?? undefined,
            },
            tx,
          );
        }
        if (change.newThreshold !== change.currentThreshold) {
          await tx.productVariant.update({
            where: { id: change.variantId },
            data: { lowStockThreshold: change.newThreshold },
          });
        }
      }
      return {
        applied: plan.changes.length,
        stockChanges: plan.changes.filter((change) => change.delta !== 0).length,
        unitsAdded: plan.changes.reduce((sum, change) => sum + Math.max(0, change.delta), 0),
        unitsRemoved: plan.changes.reduce((sum, change) => sum + Math.max(0, -change.delta), 0),
        unchanged: plan.unchanged,
      };
    },
    { timeout: 60_000 },
  );
}
