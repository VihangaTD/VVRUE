import type { MetadataRoute } from "next";

import { BRAND_LOGOS } from "@/lib/brand";
import { siteConfig } from "@/lib/site-config";
import { getSiteIdentity } from "@/lib/storefront/identity";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const identity = await getSiteIdentity();
  return {
    name: identity.seo.defaultTitle,
    short_name: identity.name,
    description: identity.seo.defaultDescription,
    start_url: "/",
    display: "standalone",
    background_color: siteConfig.themeColor.light,
    theme_color: siteConfig.themeColor.dark,
    icons: [
      { src: BRAND_LOGOS.favicon?.src ?? "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
      ...(BRAND_LOGOS.icon192
        ? [{ src: BRAND_LOGOS.icon192.src, sizes: "192x192", type: "image/png" }]
        : []),
      ...(BRAND_LOGOS.icon512
        ? [{ src: BRAND_LOGOS.icon512.src, sizes: "512x512", type: "image/png" }]
        : []),
    ],
  };
}
