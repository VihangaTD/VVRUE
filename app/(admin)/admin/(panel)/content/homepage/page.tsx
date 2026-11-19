import type { Metadata } from "next";

import { ContentNav } from "@/components/admin/content/content-nav";
import { HomepageEditor } from "@/components/admin/content/homepage-editor";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { getCloudinaryConfig } from "@/lib/media/cloudinary";
import { getPickerProducts } from "@/lib/services/admin-promotions";
import { getDocumentState } from "@/lib/services/cms";
import { mediaListSelect, toMediaItem } from "@/lib/services/media";

export const metadata: Metadata = { title: "Homepage" };

async function load() {
  await requireAdmin();
  const state = await getDocumentState("homepage");
  const sections = [...state.value.sections, ...state.published.sections];
  const productIds = sections.flatMap((section) =>
    section.type === "FEATURED_PRODUCTS" ? section.settings.productIds : [],
  );
  const mediaIds = sections.flatMap((section) =>
    [section.mediaAssetId, section.mobileMediaAssetId].filter((id): id is string => Boolean(id)),
  );
  const [collections, categories, products, media] = await Promise.all([
    prisma.collection.findMany({
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { id: true, name: true, slug: true, isActive: true },
    }),
    prisma.productCategory.findMany({
      orderBy: [{ position: "asc" }, { name: "asc" }],
      select: { slug: true, name: true, isActive: true },
    }),
    getPickerProducts([...new Set(productIds)]),
    prisma.mediaAsset.findMany({
      where: { id: { in: [...new Set(mediaIds)] } },
      select: mediaListSelect,
    }),
  ]);
  return {
    state,
    options: {
      collections,
      categories,
      products,
      media: Object.fromEntries(media.map((row) => [row.id, toMediaItem(row)])),
      cloudinaryEnabled: getCloudinaryConfig() !== null,
    },
  };
}

export default async function HomepageContentPage() {
  await requireAdminPage();
  const { state, options } = await load();
  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Homepage"
        description="Add, reorder, hide, and edit sections. Preview the draft on the real homepage before publishing."
      />
      <ContentNav current="homepage" />
      <HomepageEditor
        value={state.value}
        published={state.published}
        status={state}
        options={options}
      />
    </div>
  );
}
