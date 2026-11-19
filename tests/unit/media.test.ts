// @vitest-environment node
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { fillSeries, percentChange, periodRange } from "@/lib/admin/periods";
import { adminBreadcrumbs, adminNav } from "@/lib/admin-nav";
import {
  createUploadTicket,
  isOwnPublicId,
  signParams,
  type CloudinaryConfig,
} from "@/lib/media/cloudinary";
import {
  checkFile,
  checkStoredAsset,
  FOLDER_PATTERN,
  normalizeFolder,
  thumbnailUrl,
} from "@/lib/media/rules";

const config: CloudinaryConfig = {
  cloudName: "demo-cloud",
  apiKey: "1234567890",
  apiSecret: "super-secret-value",
  rootFolder: "vv",
  apiBaseUrl: "https://api.cloudinary.com",
};

describe("Cloudinary signatures", () => {
  it("matches the worked example in Cloudinary's documentation", () => {
    expect(
      signParams(
        {
          eager: "w_400,h_300,c_pad|w_260,h_200,c_crop",
          public_id: "sample_image",
          timestamp: 1315060510,
        },
        "abcd",
      ),
    ).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });

  it("signs a per-file ticket without ever exposing the secret", () => {
    const ticket = createUploadTicket(config, {
      kind: "image",
      folder: "products",
      now: 1_700_000_000_000,
    });
    expect(ticket.uploadUrl).toBe("https://api.cloudinary.com/v1_1/demo-cloud/image/upload");
    expect(ticket.publicId).toMatch(/^vv\/products\/[a-f0-9]{24}$/);
    expect(JSON.stringify(ticket)).not.toContain(config.apiSecret);
    expect(ticket.fields).toMatchObject({
      api_key: config.apiKey,
      timestamp: "1700000000",
      public_id: ticket.publicId,
      allowed_formats: "jpg,jpeg,png,webp,avif,gif",
      overwrite: "false",
    });
    // The signature covers every signed field, so none can be changed client-side.
    const { api_key: _key, signature, ...signed } = ticket.fields;
    const payload = Object.keys(signed)
      .sort()
      .map((key) => `${key}=${signed[key]}`)
      .join("&");
    expect(signature).toBe(
      createHash("sha1").update(`${payload}${config.apiSecret}`).digest("hex"),
    );
    expect(signParams({ ...signed, public_id: "vv/products/other" }, config.apiSecret)).not.toBe(
      signature,
    );
  });

  it("only accepts public IDs issued for this store's root folder", () => {
    const ticket = createUploadTicket(config, { kind: "video", folder: "editorial/autumn" });
    expect(isOwnPublicId(config, ticket.publicId)).toBe(true);
    expect(isOwnPublicId(config, "other/products/0123456789abcdef01234567")).toBe(false);
    expect(isOwnPublicId(config, "vv/../secrets/0123456789abcdef01234567")).toBe(false);
    expect(isOwnPublicId(config, "vv/products/not-a-random-id")).toBe(false);
  });
});

describe("media rules", () => {
  it("restricts file types and sizes", () => {
    expect(checkFile({ type: "image/png", size: 1024 })).toBeNull();
    expect(checkFile({ type: "video/mp4", size: 50 * 1024 * 1024 })).toBeNull();
    expect(checkFile({ type: "image/svg+xml", size: 1024 })).toMatch(/Unsupported/);
    expect(checkFile({ type: "application/pdf", size: 1024 })).toMatch(/Unsupported/);
    expect(checkFile({ type: "image/jpeg", size: 16 * 1024 * 1024 })).toMatch(/Too large/);
    expect(checkFile({ type: "video/webm", size: 101 * 1024 * 1024 })).toMatch(/Too large/);
    expect(checkFile({ type: "image/jpeg", size: 0 })).toMatch(/empty/);
  });

  it("re-checks what Cloudinary actually stored", () => {
    expect(checkStoredAsset({ resourceType: "image", format: "webp", bytes: 2048 })).toBeNull();
    expect(checkStoredAsset({ resourceType: "image", format: "svg", bytes: 2048 })).toMatch(
      /isn't allowed/,
    );
    expect(
      checkStoredAsset({ resourceType: "video", format: "mp4", bytes: 200 * 1024 * 1024 }),
    ).toMatch(/larger/);
    expect(checkStoredAsset({ resourceType: "raw", format: "zip", bytes: 1 })).toMatch(
      /Unsupported/,
    );
  });

  it("normalises folder names", () => {
    expect(normalizeFolder(" Look Book/Autumn 26 ")).toBe("look-book/autumn-26");
    expect(normalizeFolder("a/b/c/d")).toBe("a/b/c");
    expect(normalizeFolder("../../etc")).toBe("etc");
    expect(FOLDER_PATTERN.test("products/tees")).toBe(true);
    expect(FOLDER_PATTERN.test("Products")).toBe(false);
    expect(FOLDER_PATTERN.test("a//b")).toBe(false);
  });

  it("builds transformed thumbnails for Cloudinary URLs only", () => {
    expect(
      thumbnailUrl("https://res.cloudinary.com/demo/image/upload/v12/vv/products/abc.jpg", {
        width: 100,
        height: 100,
      }),
    ).toBe(
      "https://res.cloudinary.com/demo/image/upload/c_fill,w_100,h_100,f_auto,q_auto/v12/vv/products/abc.jpg",
    );
    expect(
      thumbnailUrl("https://res.cloudinary.com/demo/video/upload/v1/vv/clip.mp4", { video: true }),
    ).toBe(
      "https://res.cloudinary.com/demo/video/upload/c_fill,w_320,h_320,f_auto,q_auto,so_0/v1/vv/clip.jpg",
    );
    expect(thumbnailUrl("/demo/products/tee.webp")).toBe("/demo/products/tee.webp");
  });
});

describe("dashboard periods", () => {
  const now = new Date("2026-11-02T15:30:00Z");

  it("covers whole UTC days ending now, with an equally long previous window", () => {
    const range = periodRange("7d", now);
    expect(range.start.toISOString()).toBe("2026-10-27T00:00:00.000Z");
    expect(range.previousStart.toISOString()).toBe("2026-10-20T00:00:00.000Z");
    expect(range.previousEnd.getTime() - range.previousStart.getTime()).toBe(
      range.end.getTime() - range.start.getTime(),
    );
    expect(periodRange("12m", now).start.toISOString()).toBe("2025-12-01T00:00:00.000Z");
  });

  it("fills every bucket, using real zeros for days without sales", () => {
    const range = periodRange("7d", now);
    const series = fillSeries(
      [{ bucket: new Date("2026-10-30T00:00:00Z"), revenue: 4200, orders: 2 }],
      range,
    );
    expect(series).toHaveLength(7);
    expect(series.map((point) => point.bucket)[0]).toBe("2026-10-27");
    expect(series.find((point) => point.bucket === "2026-10-30")).toEqual({
      bucket: "2026-10-30",
      revenue: 4200,
      orders: 2,
    });
    expect(series.filter((point) => point.orders === 0)).toHaveLength(6);

    const months = fillSeries([], periodRange("12m", now));
    expect(months).toHaveLength(12);
    expect(months.at(-1)?.bucket).toBe("2026-11-01");
  });

  it("reports change only when there is a baseline", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 200)).toBe(-75);
    expect(percentChange(10, 0)).toBeNull();
  });
});

describe("admin navigation", () => {
  it("lists every required section in order", () => {
    expect(adminNav.map((item) => item.title)).toEqual([
      "Dashboard",
      "Orders",
      "Products",
      "Collections",
      "Inventory",
      "Discounts",
      "Reviews",
      "Content",
      "Media Library",
      "Customers",
      "Subscribers",
      "Analytics",
      "Settings",
      "Notifications",
      "Audit Logs",
    ]);
  });

  it("derives page titles and breadcrumbs from the URL", () => {
    expect(adminBreadcrumbs("/admin/media")).toEqual([{ title: "Media Library", href: null }]);
    expect(adminBreadcrumbs("/admin/products/abc/edit")).toEqual([
      { title: "Products", href: "/admin/products" },
      { title: "Edit product", href: null },
    ]);
    expect(adminBreadcrumbs("/admin/products/new")).toEqual([
      { title: "Products", href: "/admin/products" },
      { title: "New product", href: null },
    ]);
    expect(adminBreadcrumbs("/admin/account")).toEqual([
      { title: "Account & security", href: null },
    ]);
  });
});
