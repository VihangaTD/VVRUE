import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type * as AuthConfigModule from "@/lib/auth/config";
import type { AdminAuthConfig } from "@/lib/auth/config";
import type * as CloudinaryModule from "@/lib/media/cloudinary";
import type { CloudinaryConfig } from "@/lib/media/cloudinary";
import type * as NextServerModule from "next/server";

/**
 * Media library, product galleries, admin search, and dashboard figures
 * against the real database. Cloudinary's HTTP API is replaced by a fetch
 * stub; Next's request APIs by an in-memory cookie jar.
 */
const h = vi.hoisted(() => ({
  auth: null as AdminAuthConfig | null,
  cloudinary: null as CloudinaryConfig | null,
  cookies: new Map<string, string>(),
}));

vi.mock("@/lib/auth/config", async (importOriginal) => ({
  ...(await importOriginal<typeof AuthConfigModule>()),
  getAdminAuthConfig: () => h.auth,
}));
vi.mock("@/lib/media/cloudinary", async (importOriginal) => ({
  ...(await importOriginal<typeof CloudinaryModule>()),
  getCloudinaryConfig: () => h.cloudinary,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (h.cookies.has(name) ? { name, value: h.cookies.get(name) } : undefined),
    set: (name: string, value: string) => void h.cookies.set(name, value),
    delete: (name: string) => void h.cookies.delete(name),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.50", "user-agent": "vitest" }),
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
const media = await import("@/lib/services/media");
const actions = await import("@/lib/actions/admin-media");
const { adminSearchAction } = await import("@/lib/actions/admin-search");
const { loadDashboardData, getDashboardData } = await import("@/lib/admin/dashboard");
const { markOrderPaid, recordPaymentAttempt } = await import("@/lib/services/orders");
const { createProduct, placeOrder } = await import("./factories");

const CLOUDINARY: CloudinaryConfig = {
  cloudName: "test-cloud",
  apiKey: "test-key",
  apiSecret: "test-secret-never-sent",
  rootFolder: "vv",
  apiBaseUrl: "https://cloudinary.test",
};

type Stored = {
  format: string;
  bytes: number;
  resource_type: "image" | "video";
  width?: number;
  height?: number;
};
let cloud: Map<string, Stored>;
let destroyed: string[];
const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.includes("/destroy")) {
    const body = new URLSearchParams(String(init?.body));
    const id = body.get("public_id") ?? "";
    expect(body.get("signature")).toMatch(/^[a-f0-9]{40}$/);
    destroyed.push(id);
    cloud.delete(id);
    return Response.json({ result: "ok" });
  }
  const match = /\/resources\/(image|video)\/upload\/(.+)$/.exec(url);
  if (match) {
    expect(new Headers(init?.headers).get("authorization")).toMatch(/^Basic /);
    const publicId = decodeURIComponent(match[2] ?? "");
    const stored = cloud.get(publicId);
    if (!stored) return new Response("{}", { status: 404 });
    return Response.json({
      public_id: publicId,
      version: 17,
      secure_url: `https://res.cloudinary.com/test-cloud/${stored.resource_type}/upload/v17/${publicId}.${stored.format}`,
      ...stored,
    });
  }
  return new Response("unexpected", { status: 500 });
});

const fakeId = (n: number) => `vv/products/${n.toString(16).padStart(24, "0")}`;

async function signInAdmin(role: "OWNER" | "STAFF" = "OWNER") {
  const admin = await prisma.adminUser.create({
    data: { email: `${role.toLowerCase()}@vv.test`, name: role, passwordHash: "x", role },
  });
  const { token } = await createAdminSession(admin.id, {
    fingerprint: credentialFingerprint(h.auth!),
  });
  h.cookies.set(ADMIN_COOKIE_NAME, await sealSessionToken(token, h.auth!.secret));
  return admin;
}

async function localAsset(
  overrides: Partial<{ status: "ACTIVE" | "ARCHIVED"; resourceType: "IMAGE" | "VIDEO" }> = {},
) {
  return prisma.mediaAsset.create({
    data: {
      provider: "LOCAL",
      storageKey: `/demo/${Math.random().toString(36).slice(2)}.webp`,
      url: "/demo/x.webp",
      alt: "Demo image",
      folder: "products",
      ...overrides,
    },
  });
}

beforeAll(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => fetchMock.mockClear());
beforeEach(() => {
  cloud = new Map();
  destroyed = [];
  h.cookies.clear();
  h.cloudinary = CLOUDINARY;
  h.auth = {
    email: "owner@vv.test",
    passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
    secret: "integration-media-secret-0123456789abcdef",
    sessionVersion: "1",
  };
});

describe("upload verification", () => {
  it("stores Cloudinary's metadata, not the browser's", async () => {
    cloud.set(fakeId(1), {
      format: "webp",
      bytes: 182_000,
      resource_type: "image",
      width: 1600,
      height: 2000,
    });
    const item = await media.registerUpload(
      {
        publicId: fakeId(1),
        kind: "image",
        folder: "products",
        originalFilename: "front.webp",
        uploadedById: null,
      },
      { config: CLOUDINARY },
    );
    expect(item).toMatchObject({
      provider: "CLOUDINARY",
      storageKey: fakeId(1),
      format: "webp",
      bytes: 182_000,
      width: 1600,
      height: 2000,
      folder: "products",
      originalFilename: "front.webp",
      status: "ACTIVE",
      usageCount: 0,
    });
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: item.id } })).version).toBe(
      17,
    );
  });

  it("deletes uploads that break the type or size rules", async () => {
    cloud.set(fakeId(2), { format: "jpg", bytes: 40 * 1024 * 1024, resource_type: "image" });
    cloud.set(fakeId(3), { format: "svg", bytes: 1000, resource_type: "image" });
    for (const id of [fakeId(2), fakeId(3)]) {
      await expect(
        media.registerUpload(
          { publicId: id, kind: "image", folder: "products", uploadedById: null },
          { config: CLOUDINARY },
        ),
      ).rejects.toMatchObject({ code: "VALIDATION" });
    }
    expect(destroyed).toEqual([fakeId(2), fakeId(3)]);
    expect(await prisma.mediaAsset.count()).toBe(0);
  });

  it("refuses public IDs it didn't issue and uploads that don't exist", async () => {
    await expect(
      media.registerUpload(
        { publicId: "someone/else/file", kind: "image", folder: "products", uploadedById: null },
        { config: CLOUDINARY },
      ),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(
      media.registerUpload(
        { publicId: fakeId(9), kind: "image", folder: "products", uploadedById: null },
        { config: CLOUDINARY },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("delete and archive", () => {
  it("refuses to delete files in use, and deletes unused ones everywhere", async () => {
    cloud.set(fakeId(4), { format: "png", bytes: 5000, resource_type: "image" });
    const unused = await media.registerUpload(
      { publicId: fakeId(4), kind: "image", folder: "products", uploadedById: null },
      { config: CLOUDINARY },
    );
    const used = await localAsset();
    const product = await createProduct();
    await prisma.productImage.create({
      data: { productId: product.id, mediaAssetId: used.id, type: "FRONT", alt: "Front" },
    });

    await expect(media.deleteMedia(used.id, { config: CLOUDINARY })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await prisma.mediaAsset.findUnique({ where: { id: used.id } })).not.toBeNull();

    expect(await media.deleteMedia(unused.id, { config: CLOUDINARY })).toMatchObject({
      storageCleanup: "done",
    });
    expect(destroyed).toEqual([fakeId(4)]);
    expect(await prisma.mediaAsset.findUnique({ where: { id: unused.id } })).toBeNull();
  });

  it("removes the record even if Cloudinary is down, reporting the orphan", async () => {
    cloud.set(fakeId(5), { format: "png", bytes: 5000, resource_type: "image" });
    const item = await media.registerUpload(
      { publicId: fakeId(5), kind: "image", folder: "products", uploadedById: null },
      { config: CLOUDINARY },
    );
    fetchMock.mockImplementationOnce(async () => new Response("down", { status: 503 }));
    expect(await media.deleteMedia(item.id, { config: CLOUDINARY })).toMatchObject({
      storageCleanup: "failed",
    });
    expect(await prisma.mediaAsset.count()).toBe(0);
  });

  it("hides archived files from the library and new galleries, but keeps existing uses", async () => {
    const kept = await localAsset();
    const fresh = await localAsset();
    const product = await createProduct();
    await media.setProductImages(product.id, [
      { mediaAssetId: kept.id, type: "FRONT", color: null, alt: "Front" },
    ]);
    await media.setMediaStatus(kept.id, "ARCHIVED");
    await media.setMediaStatus(fresh.id, "ARCHIVED");

    expect((await media.listMedia()).items.map((item) => item.id)).toEqual([]);
    expect((await media.listMedia({ status: "ARCHIVED" })).total).toBe(2);
    // Re-saving a gallery that already uses an archived file is fine...
    await media.setProductImages(product.id, [
      { mediaAssetId: kept.id, type: "FRONT", color: null, alt: "Front" },
    ]);
    // ...but archived files can't be newly attached.
    await expect(
      media.setProductImages(product.id, [
        { mediaAssetId: kept.id, type: "FRONT", color: null, alt: "Front" },
        { mediaAssetId: fresh.id, type: "BACK", color: null, alt: "Back" },
      ]),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("product galleries", () => {
  it("saves order, type, colourway, and alt text, and rejects video", async () => {
    const [a, b, c] = [await localAsset(), await localAsset(), await localAsset()];
    const product = await createProduct();
    await media.setProductImages(product.id, [
      { mediaAssetId: c.id, type: "FRONT", color: "Black", alt: "Front in black" },
      { mediaAssetId: a.id, type: "BACK", color: null, alt: "Back" },
      { mediaAssetId: b.id, type: "DETAIL", color: null, alt: "Neck label" },
    ]);
    const images = await prisma.productImage.findMany({
      where: { productId: product.id },
      orderBy: { position: "asc" },
    });
    expect(
      images.map((image) => [
        image.mediaAssetId,
        image.position,
        image.type,
        image.color,
        image.alt,
      ]),
    ).toEqual([
      [c.id, 0, "FRONT", "Black", "Front in black"],
      [a.id, 1, "BACK", null, "Back"],
      [b.id, 2, "DETAIL", null, "Neck label"],
    ]);

    const video = await localAsset({ resourceType: "VIDEO" });
    await expect(
      media.setProductImages(product.id, [
        { mediaAssetId: video.id, type: "LIFESTYLE", color: null, alt: "Clip" },
      ]),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      media.setProductImages(product.id, [
        { mediaAssetId: a.id, type: "FRONT", color: null, alt: "x" },
        { mediaAssetId: a.id, type: "BACK", color: null, alt: "y" },
      ]),
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });
});

describe("admin media actions", () => {
  it("refuse every request without an admin session", async () => {
    const asset = await localAsset();
    const product = await createProduct();
    for (const result of [
      await actions.createUploadTicketsAction({
        folder: "products",
        files: [{ name: "a.jpg", type: "image/jpeg", size: 10 }],
      }),
      await actions.registerUploadAction({
        publicId: fakeId(1),
        kind: "image",
        folder: "products",
      }),
      await actions.listMediaAction({}),
      await actions.updateMediaAction({ id: asset.id, alt: "hacked" }),
      await actions.archiveMediaAction({ id: asset.id }),
      await actions.deleteMediaAction({ id: asset.id }),
      await actions.setProductImagesAction({ productId: product.id, images: [] }),
      await adminSearchAction({ q: "tee" }),
    ]) {
      expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
    }
    expect(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } })).toMatchObject({
      alt: "Demo image",
      status: "ACTIVE",
    });
  });

  it("issue signed tickets per file and never return the API secret", async () => {
    await signInAdmin();
    const result = await actions.createUploadTicketsAction({
      folder: " Look Book ",
      files: [
        { name: "front.jpg", type: "image/jpeg", size: 1_000_000 },
        { name: "notes.pdf", type: "application/pdf", size: 1000 },
        { name: "huge.mp4", type: "video/mp4", size: 500 * 1024 * 1024 },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [ok, pdf, huge] = result.data;
    expect(ok).toMatchObject({ error: null, ticket: { kind: "image" } });
    expect(ok && ok.error === null ? ok.ticket.publicId : "").toMatch(
      /^vv\/look-book\/[a-f0-9]{24}$/,
    );
    expect(pdf?.error).toMatch(/Unsupported/);
    expect(huge?.error).toMatch(/Too large/);
    expect(JSON.stringify(result)).not.toContain(CLOUDINARY.apiSecret);

    h.cloudinary = null;
    expect(
      await actions.createUploadTicketsAction({
        folder: "products",
        files: [{ name: "a.jpg", type: "image/jpeg", size: 10 }],
      }),
    ).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Cloudinary isn't configured/),
    });
  });

  it("audit uploads, edits, deletes, and gallery changes", async () => {
    const admin = await signInAdmin();
    cloud.set(fakeId(6), { format: "jpg", bytes: 9000, resource_type: "image" });
    const uploaded = await actions.registerUploadAction({
      publicId: fakeId(6),
      kind: "image",
      folder: "products",
      originalFilename: "tee.jpg",
    });
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;
    // Only list fields go back to the browser (no relations or uploader details).
    expect(uploaded.data).not.toHaveProperty("uploadedBy");
    expect(uploaded.data).not.toHaveProperty("uploadedById");
    expect(
      (await prisma.mediaAsset.findUniqueOrThrow({ where: { id: uploaded.data.id } })).uploadedById,
    ).toBe(admin.id);

    expect(
      await actions.updateMediaAction({
        id: uploaded.data.id,
        alt: "Washed black tee",
        folder: "products/tees",
      }),
    ).toMatchObject({
      ok: true,
      data: { alt: "Washed black tee", folder: "products/tees" },
    });
    const product = await createProduct();
    expect(
      await actions.setProductImagesAction({
        productId: product.id,
        images: [{ mediaAssetId: uploaded.data.id, type: "FRONT", color: null, alt: "" }],
      }),
    ).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(
      await actions.setProductImagesAction({
        productId: product.id,
        images: [{ mediaAssetId: uploaded.data.id, type: "FRONT", color: null, alt: "Front" }],
      }),
    ).toMatchObject({ ok: true, data: { count: 1 } });
    // In use by a product: refused as a conflict.
    expect(await actions.deleteMediaAction({ id: uploaded.data.id })).toMatchObject({
      ok: false,
      code: "CONFLICT",
    });
    await actions.setProductImagesAction({ productId: product.id, images: [] });
    expect(await actions.deleteMediaAction({ id: uploaded.data.id })).toMatchObject({ ok: true });

    const actionsLogged = (
      await prisma.adminAuditLog.findMany({ orderBy: { createdAt: "asc" } })
    ).map((row) => row.action);
    expect(actionsLogged).toEqual([
      "media.upload",
      "media.update",
      "product.images_update",
      "product.images_update",
      "media.delete",
    ]);
    const rows = await prisma.adminAuditLog.findMany();
    expect(
      rows.every((row) => row.adminUserId === admin.id && row.ipAddress === "203.0.113.50"),
    ).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(CLOUDINARY.apiSecret);
  });

  it("search finds products by SKU and media by alt text", async () => {
    await signInAdmin();
    const product = await createProduct();
    await localAsset();
    const result = await adminSearchAction({ q: product.variants[0]?.sku ?? "" });
    expect(result).toMatchObject({ ok: true, data: { products: [{ id: product.id }] } });
    expect(await adminSearchAction({ q: "demo image" })).toMatchObject({
      ok: true,
      data: { media: [{ label: "Demo image" }] },
    });
  });
});

describe("dashboard figures", () => {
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

  it("shows zeros and empty states for an empty store", async () => {
    const data = await loadDashboardData("30d");
    expect(data.kpis).toMatchObject({
      revenue: { value: 0, change: null },
      orders: { value: 0 },
      averageOrderValue: { value: 0 },
      units: { value: 0 },
      lowStock: { value: 0 },
      pendingFulfillment: { value: 0 },
    });
    expect(data.series).toHaveLength(30);
    expect(data.series.every((point) => point.revenue === 0)).toBe(true);
    expect(data.recentOrders).toEqual([]);
    expect(data.hasAnyOrders).toBe(false);
  });

  it("counts only paid orders in the period, net of refunds, in the store currency", async () => {
    const product = await createProduct({
      basePrice: 5000,
      variants: [{ stock: 50 }, { stock: 2 }],
    });
    const [main, scarce] = product.variants;
    const first = await paidOrder(main?.id ?? "", 2); // 10000 + shipping
    const second = await paidOrder(main?.id ?? "", 1);
    await placeOrder([{ variantId: main?.id ?? "", quantity: 3 }]); // unpaid: excluded
    const old = await paidOrder(main?.id ?? "", 1);
    await prisma.order.update({
      where: { id: old.id },
      data: { paidAt: new Date(Date.now() - 45 * 86_400_000) },
    });
    await prisma.order.update({
      where: { id: second.id },
      data: { amountRefunded: 1000, paymentStatus: "PARTIALLY_REFUNDED" },
    });

    const data = await loadDashboardData("30d");
    const gross = first.total + second.total;
    expect(data.kpis.revenue).toMatchObject({ value: gross - 1000, gross, refunded: 1000 });
    expect(data.kpis.orders.value).toBe(2);
    expect(data.kpis.averageOrderValue.value).toBe(Math.round(gross / 2));
    expect(data.kpis.units.value).toBe(3);
    // The 45-day-old order is in the previous window, so change is measurable.
    expect(data.kpis.orders.change).toBe(100);
    // Pending fulfilment is a right-now figure: all three paid orders are unshipped.
    expect(data.kpis.pendingFulfillment.value).toBe(3);
    // The scarce variant (2 in stock, threshold 5 by default) is low.
    expect(data.kpis.lowStock.value).toBeGreaterThanOrEqual(1);
    expect(data.lowStock.map((row) => row.id)).toContain(scarce?.id);
    expect(data.series.reduce((sum, point) => sum + point.revenue, 0)).toBe(gross);
    expect(data.recentOrders).toHaveLength(4);
    expect(data.hasAnyOrders).toBe(true);
  });

  it("is only available to admins", async () => {
    await expect(getDashboardData("7d")).rejects.toMatchObject({ status: 401 });
  });
});
