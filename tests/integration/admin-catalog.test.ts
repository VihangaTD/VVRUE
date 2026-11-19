import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as AuthConfigModule from "@/lib/auth/config";
import type { AdminAuthConfig } from "@/lib/auth/config";
import type * as NextServerModule from "next/server";

/** Product, inventory, and collection management against the real database. */
const h = vi.hoisted(() => ({
  auth: null as AdminAuthConfig | null,
  cookies: new Map<string, string>(),
}));
vi.mock("@/lib/auth/config", async (importOriginal) => ({
  ...(await importOriginal<typeof AuthConfigModule>()),
  getAdminAuthConfig: () => h.auth,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookies.has(name) ? { name, value: h.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void h.cookies.set(name, value),
    delete: (name: string) => void h.cookies.delete(name),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.77", "user-agent": "vitest" }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServerModule>()),
  connection: async () => {},
}));
vi.mock("next/cache", () => ({
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

const { credentialFingerprint } = await import("@/lib/auth/config");
const { ADMIN_COOKIE_NAME, sealSessionToken } = await import("@/lib/auth/session-cookie");
const { createAdminSession } = await import("@/lib/services/admin-sessions");
const { prisma } = await import("@/lib/db/prisma");
const products = await import("@/lib/services/admin-products");
const inventory = await import("@/lib/services/admin-inventory");
const collections = await import("@/lib/services/admin-collections");
const { getLiveVariant, getPublishedProductBySlug, listPublishedProducts } =
  await import("@/lib/services/catalog");
const { cancelOrder, markOrderPaid, recordPaymentAttempt } = await import("@/lib/services/orders");
const { productInputSchema } = await import("@/lib/validations/product");
const productActions = await import("@/lib/actions/admin-products");
const inventoryActions = await import("@/lib/actions/admin-inventory");
const collectionActions = await import("@/lib/actions/admin-collections");
const exportRoute = await import("@/app/api/admin/inventory/export/route");
const { createCategory, createProduct, placeOrder } = await import("./factories");

type Input = Parameters<typeof productInputSchema.parse>[0] & object;

let categoryId = "";
let adminId = "";

/** Raw editor values, as the form submits them. */
function rawInput(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    name: "Oversized Vintage T-Shirt",
    slug: "oversized-vintage-t-shirt",
    shortDescription: "Heavyweight and washed.",
    description: "Long description.",
    categoryId,
    collectionIds: [],
    tags: ["tee"],
    basePrice: "38",
    compareAtPrice: "",
    sale: null,
    fit: "OVERSIZED",
    material: "100% cotton",
    fabricWeightGsm: 280,
    careInstructions: "Cold wash.",
    washFinish: "",
    sizeGuideId: null,
    seoTitle: "",
    seoDescription: "",
    isFeatured: false,
    isNewArrival: true,
    isBestSeller: false,
    status: "PUBLISHED",
    variants: [
      {
        color: "Black",
        colorHex: "#181817",
        size: "M",
        sku: "VV-TS-BLK-M",
        price: "",
        compareAtPrice: "",
        stock: 12,
        lowStockThreshold: 3,
        isActive: true,
      },
      {
        color: "Black",
        colorHex: "#181817",
        size: "L",
        sku: "VV-TS-BLK-L",
        price: "",
        compareAtPrice: "",
        stock: 8,
        lowStockThreshold: 3,
        isActive: true,
      },
      {
        color: "Cream",
        colorHex: "#ede5d6",
        size: "M",
        sku: "VV-TS-CRM-M",
        price: "",
        compareAtPrice: "",
        stock: 5,
        lowStockThreshold: 3,
        isActive: true,
      },
    ],
    images: [],
    ...overrides,
  } as Input;
}

function input(overrides: Partial<Record<string, unknown>> = {}) {
  return productInputSchema.parse(rawInput(overrides));
}

async function create(overrides: Partial<Record<string, unknown>> = {}) {
  return products.saveProduct({ id: null, data: input(overrides), adminUserId: adminId });
}

/** Editor values for an existing product, with edits applied. */
async function edited(
  id: string,
  change: (values: Record<string, unknown> & { variants: Array<Record<string, unknown>> }) => void,
) {
  const editor = await products.getProductForEditor(id);
  if (!editor) throw new Error("missing product");
  const values = structuredClone(editor.values) as unknown as Record<string, unknown> & {
    variants: Array<Record<string, unknown>>;
  };
  change(values);
  return productInputSchema.parse(values);
}

async function signIn(role: "OWNER" | "STAFF" = "OWNER") {
  h.auth = {
    email: "owner@vv.test",
    passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
    secret: "integration-catalog-secret-0123456789abcdef",
    sessionVersion: "1",
  };
  const admin = await prisma.adminUser.create({
    data: { email: `${role}@vv.test`, name: role, passwordHash: "x", role },
  });
  const { token } = await createAdminSession(admin.id, {
    fingerprint: credentialFingerprint(h.auth),
  });
  h.cookies.set(ADMIN_COOKIE_NAME, await sealSessionToken(token, h.auth.secret));
  return admin;
}

async function paidOrder(variantId: string, quantity: number) {
  const order = await placeOrder([{ variantId, quantity }]);
  await recordPaymentAttempt({
    orderId: order.id,
    provider: "STRIPE",
    providerReference: `cs_${order.id}`,
  });
  await markOrderPaid({
    provider: "STRIPE",
    providerReference: `cs_${order.id}`,
    amount: order.total,
    currency: "USD",
  });
  return order;
}

beforeEach(async () => {
  h.cookies.clear();
  h.auth = null;
  categoryId = (await createCategory()).id;
  adminId = (
    await prisma.adminUser.create({
      data: { email: `editor-${Date.now()}@vv.test`, name: "Editor", passwordHash: "x" },
    })
  ).id;
});

describe("product editor", () => {
  it("creates the example product with per-variant SKUs, stock ledger, and storefront visibility", async () => {
    const saved = await create();
    const variants = await prisma.productVariant.findMany({
      where: { productId: saved.id },
      orderBy: { position: "asc" },
    });
    expect(variants.map((row) => [row.color, row.size, row.sku, row.stock])).toEqual([
      ["Black", "M", "VV-TS-BLK-M", 12],
      ["Black", "L", "VV-TS-BLK-L", 8],
      ["Cream", "M", "VV-TS-CRM-M", 5],
    ]);
    const ledger = await prisma.inventoryAdjustment.findMany({
      where: { variant: { productId: saved.id } },
    });
    expect(
      ledger.every((row) => row.reason === "INITIAL_STOCK" && row.adminUserId === adminId),
    ).toBe(true);
    expect(ledger.reduce((sum, row) => sum + row.delta, 0)).toBe(25);

    const storefront = await getPublishedProductBySlug("oversized-vintage-t-shirt");
    expect(storefront).toMatchObject({ name: "Oversized Vintage T-Shirt", priceMin: 3800 });
  });

  it("records stock edits in the ledger and refuses to go below held stock", async () => {
    const saved = await create();
    const [blackM] = await prisma.productVariant.findMany({
      where: { productId: saved.id },
      orderBy: { position: "asc" },
    });
    await products.saveProduct({
      id: saved.id,
      data: await edited(saved.id, (values) => void (values.variants[0]!.stock = 10)),
      adminUserId: adminId,
    });
    const correction = await prisma.inventoryAdjustment.findFirstOrThrow({
      where: { variantId: blackM!.id, reason: "CORRECTION" },
    });
    expect(correction).toMatchObject({
      delta: -2,
      stockAfter: 10,
      note: "Set in the product editor",
    });

    await placeOrder([{ variantId: blackM!.id, quantity: 4 }]); // holds 4
    await expect(
      products.saveProduct({
        id: saved.id,
        data: await edited(saved.id, (values) => void (values.variants[0]!.stock = 3)),
        adminUserId: adminId,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION", details: { field: "variants.0.stock" } });
  });

  it("deactivates removed variants with history, deletes ones without, and reactivates re-added ones", async () => {
    const saved = await create();
    const rows = await prisma.productVariant.findMany({
      where: { productId: saved.id },
      orderBy: { position: "asc" },
    });
    // Add a variant with no stock (no history), then remove it and Cream/M (has initial-stock history).
    await products.saveProduct({
      id: saved.id,
      data: await edited(saved.id, (values) =>
        values.variants.push({
          color: "Cream",
          colorHex: "#ede5d6",
          size: "L",
          sku: "VV-TS-CRM-L",
          price: "",
          compareAtPrice: "",
          stock: 0,
          lowStockThreshold: 3,
          isActive: true,
        }),
      ),
      adminUserId: adminId,
    });
    await products.saveProduct({
      id: saved.id,
      data: await edited(saved.id, (values) => {
        values.variants = values.variants.filter((row) => row.color === "Black");
      }),
      adminUserId: adminId,
    });
    const after = await prisma.productVariant.findMany({ where: { productId: saved.id } });
    expect(after.find((row) => row.sku === "VV-TS-CRM-L")).toBeUndefined();
    expect(after.find((row) => row.id === rows[2]!.id)).toMatchObject({ isActive: false });

    // Re-adding Cream/M reuses the original row (and its history).
    await products.saveProduct({
      id: saved.id,
      data: await edited(saved.id, (values) => {
        values.variants = values.variants.filter((row) => row.isActive);
        values.variants.push({
          color: "Cream",
          colorHex: "#ede5d6",
          size: "M",
          sku: "VV-TS-CRM-M",
          price: "",
          compareAtPrice: "",
          stock: 5,
          lowStockThreshold: 3,
          isActive: true,
        });
      }),
      adminUserId: adminId,
    });
    expect(
      await prisma.productVariant.findUniqueOrThrow({ where: { id: rows[2]!.id } }),
    ).toMatchObject({ isActive: true, archivedAt: null });
  });

  it("swaps SKUs in one save and reports slug and SKU conflicts on the right field", async () => {
    const saved = await create();
    await products.saveProduct({
      id: saved.id,
      data: await edited(saved.id, (values) => {
        values.variants[0]!.sku = "VV-TS-BLK-L";
        values.variants[1]!.sku = "VV-TS-BLK-M";
      }),
      adminUserId: adminId,
    });
    const black = await prisma.productVariant.findMany({
      where: { productId: saved.id, color: "Black" },
      orderBy: { size: "asc" },
    });
    expect(black.map((row) => [row.size, row.sku])).toEqual([
      ["L", "VV-TS-BLK-M"],
      ["M", "VV-TS-BLK-L"],
    ]);

    await expect(
      create({ name: "Other", slug: "oversized-vintage-t-shirt" }),
    ).rejects.toMatchObject({ details: { field: "slug" } });
    await expect(
      create({
        name: "Other",
        slug: "other-tee",
        variants: [
          {
            color: "Black",
            colorHex: null,
            size: "S",
            sku: "VV-TS-CRM-M",
            price: "",
            compareAtPrice: "",
            stock: 1,
            lowStockThreshold: 3,
            isActive: true,
          },
        ],
      }),
    ).rejects.toMatchObject({ details: { field: "variants.0.sku" } });
  });

  it("schedules sales through the pricing engine, keeping variant price differences", async () => {
    const saved = await create();
    await products.saveProduct({
      id: saved.id,
      data: await edited(saved.id, (values) => {
        values.variants[1]!.price = "42.00"; // Black/L costs more
        values.sale = {
          price: "30",
          startsAt: new Date(Date.now() - 60_000).toISOString(),
          endsAt: "",
        };
      }),
      adminUserId: adminId,
    });
    expect(await getLiveVariant({ productId: saved.id, color: "Black", size: "M" })).toMatchObject({
      price: 3000,
      compareAtPrice: 3800,
    });
    expect(await getLiveVariant({ productId: saved.id, color: "Black", size: "L" })).toMatchObject({
      price: 3400,
      compareAtPrice: 4200,
    });
    expect((await listPublishedProducts({ onSale: true })).items.map((item) => item.id)).toContain(
      saved.id,
    );
    expect((await products.getProductForEditor(saved.id))?.values.sale).toMatchObject({
      price: "30.00",
      endsAt: "",
    });

    // A future sale isn't applied yet; removing it deletes the campaign.
    await products.saveProduct({
      id: saved.id,
      data: await edited(saved.id, (values) => {
        values.sale = {
          price: "30.00",
          startsAt: new Date(Date.now() + 86_400_000).toISOString(),
          endsAt: "",
        };
      }),
      adminUserId: adminId,
    });
    expect(await getLiveVariant({ productId: saved.id, color: "Black", size: "M" })).toMatchObject({
      price: 3800,
      compareAtPrice: null,
    });
    await products.saveProduct({
      id: saved.id,
      data: await edited(saved.id, (values) => void (values.sale = null)),
      adminUserId: adminId,
    });
    expect(
      await prisma.promotionCampaign.count({ where: { slug: products.productSaleSlug(saved.id) } }),
    ).toBe(0);
  });
});

describe("lifecycle", () => {
  it("archives without touching order history, and only deletes never-sold products", async () => {
    const saved = await create();
    const variant = await prisma.productVariant.findFirstOrThrow({
      where: { productId: saved.id, sku: "VV-TS-BLK-M" },
    });
    const order = await paidOrder(variant.id, 2);

    await products.setProductsStatus([saved.id], "ARCHIVED");
    expect(await getPublishedProductBySlug(saved.slug)).toBeNull();
    const lines = await prisma.orderItem.findMany({ where: { orderId: order.id } });
    expect(lines[0]).toMatchObject({
      productName: "Oversized Vintage T-Shirt",
      sku: "VV-TS-BLK-M",
      quantity: 2,
      productId: saved.id,
    });
    await expect(products.deleteProductPermanently(saved.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });

    await products.setProductsStatus([saved.id], "DRAFT");
    expect(await prisma.product.findUniqueOrThrow({ where: { id: saved.id } })).toMatchObject({
      status: "DRAFT",
      archivedAt: null,
    });

    const draft = await create({
      name: "Sample",
      slug: "sample-tee",
      status: "DRAFT",
      variants: [
        {
          color: "Black",
          colorHex: null,
          size: "M",
          sku: "SAMPLE-1",
          price: "",
          compareAtPrice: "",
          stock: 3,
          lowStockThreshold: 3,
          isActive: true,
        },
      ],
    });
    await products.deleteProductPermanently(draft.id);
    expect(await prisma.product.findUnique({ where: { id: draft.id } })).toBeNull();
    expect(
      await prisma.inventoryAdjustment.count({
        where: { note: "Initial stock", variant: { sku: "SAMPLE-1" } },
      }),
    ).toBe(0);
  });

  it("duplicates as a draft with new SKUs, no stock, and the same images and collections", async () => {
    const collection = await prisma.collection.create({ data: { name: "Drop", slug: "drop" } });
    const asset = await prisma.mediaAsset.create({
      data: { provider: "LOCAL", storageKey: "/demo/a.webp", url: "/demo/a.webp" },
    });
    const saved = await create({
      collectionIds: [collection.id],
      images: [{ mediaAssetId: asset.id, type: "FRONT", color: "Black", alt: "Front" }],
    });
    const copy = await products.duplicateProduct(saved.id, adminId);
    const row = await prisma.product.findUniqueOrThrow({
      where: { id: copy.id },
      include: { variants: true, images: true, collections: true },
    });
    expect(row).toMatchObject({
      status: "DRAFT",
      slug: "oversized-vintage-t-shirt-copy",
      name: "Oversized Vintage T-Shirt (copy)",
    });
    expect(row.variants.map((variant) => [variant.sku, variant.stock]).sort()).toEqual([
      ["VV-TS-BLK-L-COPY", 0],
      ["VV-TS-BLK-M-COPY", 0],
      ["VV-TS-CRM-M-COPY", 0],
    ]);
    expect(row.images).toHaveLength(1);
    expect(row.collections.map((entry) => entry.collectionId)).toEqual([collection.id]);
    expect((await products.duplicateProduct(saved.id, adminId)).slug).toBe(
      "oversized-vintage-t-shirt-copy-2",
    );
  });

  it("bulk-publishes only products that can be sold", async () => {
    const ready = await create({ status: "DRAFT" });
    const empty = await createProduct({ status: "DRAFT" });
    await prisma.productVariant.updateMany({
      where: { productId: empty.id },
      data: { isActive: false },
    });
    const result = await products.setProductsStatus([ready.id, empty.id], "PUBLISHED");
    expect(result.updated.map((row) => row.id)).toEqual([ready.id]);
    expect(result.skipped).toEqual([
      expect.objectContaining({ id: empty.id, reason: "no active variants" }),
    ]);
  });
});

describe("inventory", () => {
  it("adjusts with reasons, never below zero or held stock, and logs sales and cancellations", async () => {
    const product = await createProduct({ variants: [{ stock: 5 }] });
    const variantId = product.variants[0]!.id;

    expect(
      await inventory.adjustInventory({
        variantId,
        mode: "add",
        quantity: 10,
        reason: "RESTOCK",
        adminUserId: adminId,
      }),
    ).toMatchObject({ before: 5, after: 15 });
    expect(
      await inventory.adjustInventory({
        variantId,
        mode: "set",
        quantity: 12,
        reason: "CORRECTION",
        note: "Recount",
        adminUserId: adminId,
      }),
    ).toMatchObject({ delta: -3, after: 12 });
    await expect(
      inventory.adjustInventory({
        variantId,
        mode: "remove",
        quantity: 13,
        reason: "DAMAGE",
        note: "x",
        adminUserId: adminId,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      inventory.adjustInventory({
        variantId,
        mode: "set",
        quantity: 12,
        reason: "CORRECTION",
        note: "x",
        adminUserId: adminId,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    const paid = await paidOrder(variantId, 2);
    await placeOrder([{ variantId, quantity: 9 }]); // holds 9 of the 10 left
    await expect(
      inventory.adjustInventory({
        variantId,
        mode: "remove",
        quantity: 2,
        reason: "DAMAGE",
        note: "Torn",
        adminUserId: adminId,
      }),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/held by open checkouts/),
    });
    await cancelOrder({
      orderId: paid.id,
      reason: "Customer request",
      actor: { actorType: "ADMIN" },
    });

    const ledger = await inventory.listAdjustments({ variantId });
    expect(ledger.rows.map((row) => [row.reason, row.delta])).toEqual([
      ["CANCELLATION", 2],
      ["SALE", -2],
      ["CORRECTION", -3],
      ["RESTOCK", 10],
      ["INITIAL_STOCK", 5],
    ]);
    expect(ledger.rows[1]?.orderNumber).toBe(paid.orderNumber);

    await inventory.updateLowStockThreshold(variantId, 15);
    expect((await inventory.listInventory({ stock: "low" })).rows.map((row) => row.id)).toContain(
      variantId,
    );
  });

  it("exports CSV and imports it back only when every row is valid", async () => {
    const product = await createProduct({ variants: [{ stock: 4 }, { stock: 6 }] });
    const [a, b] = product.variants;
    await prisma.product.update({
      where: { id: product.id },
      data: { name: "=cmd|' /C calc'!A0" },
    });
    const csv = await inventory.exportInventoryCsv();
    expect(csv.split("\r\n")[0]).toBe(
      "sku,product,color,size,product_status,variant_active,stock,reserved,available,low_stock_threshold",
    );
    expect(csv).toContain("'=cmd");

    const edited = csv
      .replace(`${a!.sku},`, `${a!.sku},`)
      .split("\r\n")
      .map((line) => {
        if (line.startsWith(`${a!.sku},`)) return line.replace(/,4,0,4,(\d+)$/, ",9,0,9,2");
        return line;
      })
      .join("\r\n");
    const preview = await inventory.previewInventoryImport(edited);
    expect(preview.errors).toEqual([]);
    expect(preview.changes).toEqual([
      expect.objectContaining({
        sku: a!.sku,
        currentStock: 4,
        newStock: 9,
        delta: 5,
        newThreshold: 2,
      }),
    ]);

    const bad = `sku,adjust\n${a!.sku},+2\n${b!.sku},-7\nNOPE,1\n${a!.sku},1\n`;
    const badPreview = await inventory.previewInventoryImport(bad);
    expect(badPreview.errors.map((error) => error.message)).toEqual([
      expect.stringMatching(/negative/),
      "Unknown SKU.",
      expect.stringMatching(/Duplicate SKU/),
    ]);
    await expect(
      inventory.applyInventoryImport(bad, { reason: "RESTOCK", adminUserId: adminId }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: a!.id } })).stock).toBe(4);

    const applied = await inventory.applyInventoryImport(edited, {
      reason: "CORRECTION",
      note: "Stocktake",
      adminUserId: adminId,
    });
    expect(applied).toMatchObject({ applied: 1, unitsAdded: 5, unitsRemoved: 0 });
    expect(await prisma.productVariant.findUniqueOrThrow({ where: { id: a!.id } })).toMatchObject({
      stock: 9,
      lowStockThreshold: 2,
    });
    expect(
      await prisma.inventoryAdjustment.findFirstOrThrow({
        where: { variantId: a!.id, reason: "CORRECTION" },
      }),
    ).toMatchObject({
      delta: 5,
      note: "CSV import: Stocktake",
      adminUserId: adminId,
    });

    // Stock held after the preview makes the same file invalid at apply time.
    const tight = `sku,stock\n${b!.sku},1\n`;
    expect((await inventory.previewInventoryImport(tight)).errors).toEqual([]);
    await placeOrder([{ variantId: b!.id, quantity: 3 }]);
    await expect(
      inventory.applyInventoryImport(tight, { reason: "CORRECTION", adminUserId: adminId }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: b!.id } })).stock).toBe(6);
  });
});

describe("collections", () => {
  it("creates, reorders, and refuses to delete collections used on the homepage", async () => {
    const base = {
      description: null,
      heroImageId: null,
      isActive: true,
      isFeatured: false,
      seoTitle: null,
      seoDescription: null,
    };
    const first = await collections.saveCollection(null, { ...base, name: "First", slug: "first" });
    const second = await collections.saveCollection(null, {
      ...base,
      name: "Second",
      slug: "second",
    });
    await expect(
      collections.saveCollection(null, { ...base, name: "Dup", slug: "first" }),
    ).rejects.toMatchObject({ details: { field: "slug" } });

    await collections.moveCollection(second.id, "up");
    expect((await collections.listAdminCollections()).map((row) => row.slug)).toEqual([
      "second",
      "first",
    ]);

    await prisma.homepageSection.create({
      data: {
        type: "COLLECTION_SPOTLIGHT",
        label: "Spotlight",
        collectionId: first.id,
        position: 0,
      },
    });
    await expect(collections.deleteCollection(first.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await collections.deleteCollection(second.id);
    expect(await prisma.collection.count()).toBe(1);
  });
});

describe("authorization", () => {
  it("refuses every catalog and inventory action without an admin session", async () => {
    const product = await createProduct();
    for (const result of [
      await productActions.saveProductAction({ id: null, data: { name: "x" } }),
      await productActions.setProductStatusAction({ ids: [product.id], status: "ARCHIVED" }),
      await productActions.duplicateProductAction({ id: product.id }),
      await productActions.deleteProductAction({ id: product.id }),
      await inventoryActions.adjustStockAction({
        variantId: product.variants[0]!.id,
        mode: "add",
        quantity: 5,
        reason: "RESTOCK",
      }),
      await inventoryActions.applyImportAction({ csv: "sku,stock\nX,1", reason: "RESTOCK" }),
      await collectionActions.saveCollectionAction({ id: null, data: { name: "x" } }),
    ]) {
      expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
    }
    expect(
      (await exportRoute.GET(new Request("http://localhost/api/admin/inventory/export"))).status,
    ).toBe(401);
    expect(await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).toMatchObject({
      status: "PUBLISHED",
    });
  });

  it("lets staff edit but not permanently delete, and audits changes", async () => {
    await signIn("STAFF");
    const draft = await createProduct({ status: "DRAFT" });
    expect(await productActions.deleteProductAction({ id: draft.id })).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    const saved = await productActions.saveProductAction({
      id: null,
      data: rawInput({ slug: "staff-tee", variants: [] }),
    });
    expect(saved).toMatchObject({ ok: false, code: "VALIDATION" });

    const created = await productActions.saveProductAction({
      id: null,
      data: rawInput({
        slug: "staff-tee",
        variants: [
          {
            color: "Black",
            colorHex: null,
            size: "M",
            sku: "STAFF-1",
            price: "",
            compareAtPrice: "",
            stock: 2,
            lowStockThreshold: 3,
            isActive: true,
          },
        ],
      }),
    });
    expect(created).toMatchObject({ ok: true, data: { created: true } });
    const response = await exportRoute.GET(
      new Request("http://localhost/api/admin/inventory/export"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(await response.text()).toContain("STAFF-1");
    const actions = (await prisma.adminAuditLog.findMany({ orderBy: { createdAt: "asc" } })).map(
      (row) => row.action,
    );
    expect(actions).toEqual(["product.create", "inventory.export"]);
  });
});
