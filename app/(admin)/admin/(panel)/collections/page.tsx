import type { Metadata } from "next";

import { CollectionManager } from "@/components/admin/collections/collection-manager";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { getCloudinaryConfig } from "@/lib/media/cloudinary";
import { listAdminCollections } from "@/lib/services/admin-collections";

export const metadata: Metadata = { title: "Collections" };

async function load() {
  await requireAdmin();
  return listAdminCollections();
}

export default async function CollectionsPage() {
  await requireAdminPage();
  const collections = await load();
  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Collections"
        description="Curated groupings shown at /collections, in this order. Hidden collections aren't shown in the store."
      />
      <CollectionManager
        collections={collections}
        cloudinaryEnabled={getCloudinaryConfig() !== null}
      />
    </div>
  );
}
