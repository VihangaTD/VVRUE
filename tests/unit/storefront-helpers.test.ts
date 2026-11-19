import { describe, expect, it } from "vitest";

import {
  cloudinaryImageUrl,
  cloudinaryLoader,
  cloudinaryVideoPoster,
  cloudinaryVideoUrl,
  isCloudinaryUrl,
} from "@/lib/cloudinary/url";
import { homepageSectionSettingsSchemas } from "@/lib/validations/content";
import { PAYMENT_METHODS, settingSchemas } from "@/lib/validations/settings";

const IMAGE = "https://res.cloudinary.com/vv/image/upload/v1712/products/archive-tee.jpg";
const VIDEO = "https://res.cloudinary.com/vv/video/upload/v1712/hero/lookbook.mp4";

describe("Cloudinary delivery URLs", () => {
  it("detects Cloudinary hosts only", () => {
    expect(isCloudinaryUrl(IMAGE)).toBe(true);
    expect(isCloudinaryUrl("/demo/editorial/hero.jpg")).toBe(false);
    expect(isCloudinaryUrl("https://evil.example/res.cloudinary.com/x.jpg")).toBe(false);
  });

  it("adds auto format/quality and width transforms after /upload/", () => {
    expect(cloudinaryImageUrl(IMAGE, { width: 800 })).toBe(
      "https://res.cloudinary.com/vv/image/upload/f_auto,q_auto,c_limit,w_800/v1712/products/archive-tee.jpg",
    );
    expect(cloudinaryLoader({ src: IMAGE, width: 640, quality: 70 })).toContain(
      "f_auto,q_70,c_limit,w_640/",
    );
    expect(
      cloudinaryImageUrl(IMAGE, { width: 400, height: 500, crop: "fill", gravity: "auto" }),
    ).toContain("c_fill,w_400,h_500,g_auto/");
  });

  it("leaves non-Cloudinary URLs untouched", () => {
    expect(cloudinaryImageUrl("/demo/a.jpg", { width: 300 })).toBe("/demo/a.jpg");
  });

  it("derives video delivery and poster URLs", () => {
    expect(cloudinaryVideoUrl(VIDEO)).toContain("/video/upload/f_auto,q_auto,c_limit,w_1600/");
    expect(cloudinaryVideoPoster(VIDEO)).toBe(
      "https://res.cloudinary.com/vv/video/upload/so_0,f_auto,q_auto,c_limit,w_1600/v1712/hero/lookbook.jpg",
    );
    expect(cloudinaryVideoPoster(IMAGE)).toBeNull();
  });
});

describe("homepage section settings", () => {
  it("applies defaults for product sections and reviews", () => {
    expect(
      homepageSectionSettingsSchemas.FEATURED_PRODUCTS.parse({ source: "best-sellers" }),
    ).toEqual({
      source: "best-sellers",
      limit: 8,
      layout: "rail",
      windowDays: 90,
      fallback: "flagged",
      productIds: [],
    });
    // Reviews default to showing every rating rather than cherry-picking.
    expect(homepageSectionSettingsSchemas.REVIEWS.parse({}).minRating).toBe(1);
  });

  it("validates hero CTAs, editorial points, and marquee rows", () => {
    expect(
      homepageSectionSettingsSchemas.HERO.safeParse({ secondaryCta: { label: "", href: "/shop" } })
        .success,
    ).toBe(false);
    expect(
      homepageSectionSettingsSchemas.EDITORIAL.safeParse({
        layout: "statement",
        points: Array.from({ length: 5 }, () => ({ title: "t", body: "b" })),
      }).success,
    ).toBe(false);
    expect(
      homepageSectionSettingsSchemas.MARQUEE.safeParse({ items: ["VVRUE"], rows: 3 }).success,
    ).toBe(false);
  });

  it("defaults accepted payments to every supported method", () => {
    const store = settingSchemas.store.parse({ name: "VVRUE", supportEmail: "a@b.co" });
    expect(store.acceptedPayments).toEqual([...PAYMENT_METHODS]);
  });
});
