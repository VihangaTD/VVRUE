import type { MetadataRoute } from "next";

import { siteConfig } from "@/lib/site-config";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Private or per-person pages (order links, review links, newsletter tokens).
      disallow: [
        "/admin",
        "/api/",
        "/cart",
        "/checkout",
        "/orders/",
        "/reviews/",
        "/newsletter/",
        "/account",
        "/wishlist",
        "/search",
        "/design-system",
      ],
    },
    sitemap: new URL("/sitemap.xml", siteConfig.url).toString(),
    host: siteConfig.url,
  };
}
