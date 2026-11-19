import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { CACHE_TAGS } from "@/lib/cache-tags";
import { prisma } from "@/lib/db/prisma";
import { getSettings } from "@/lib/services/settings";

/**
 * Store name, SEO defaults, favicon, and sharing image from Settings, for
 * metadata and the web manifest. Cached; Settings saves expire the tag.
 */
export async function getSiteIdentity() {
  "use cache";
  cacheLife("hours");
  cacheTag(CACHE_TAGS.settings);

  const { store, seo } = await getSettings(["store", "seo"] as const);
  const mediaIds = [store.faviconMediaId, seo.ogImageMediaId].filter((id): id is string =>
    Boolean(id),
  );
  const media = mediaIds.length
    ? await prisma.mediaAsset.findMany({
        where: { id: { in: mediaIds }, resourceType: "IMAGE", status: "ACTIVE" },
        select: { id: true, url: true, alt: true, width: true, height: true, format: true },
      })
    : [];
  const find = (id: string | null) => (id ? (media.find((row) => row.id === id) ?? null) : null);
  const favicon = find(store.faviconMediaId);
  const ogImage = find(seo.ogImageMediaId);

  return {
    name: store.name,
    legalName: store.legalName,
    description: store.description,
    socialLinks: store.socialLinks.map((link) => link.url),
    seo,
    favicon: favicon
      ? { url: favicon.url, type: favicon.format ? `image/${favicon.format}` : undefined }
      : null,
    ogImage: ogImage
      ? {
          url: ogImage.url,
          alt: ogImage.alt ?? store.name,
          width: ogImage.width ?? 1200,
          height: ogImage.height ?? 630,
        }
      : null,
  };
}
