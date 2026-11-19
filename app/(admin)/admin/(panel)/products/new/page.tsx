import type { Metadata } from "next";

import { AdminPageHeader } from "@/components/admin/page-header";
import { ProductEditor } from "@/components/admin/products/editor/product-editor";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { getCloudinaryConfig } from "@/lib/media/cloudinary";
import { getProductEditorOptions } from "@/lib/services/admin-products";
import { EMPTY_PRODUCT } from "@/lib/validations/product";

export const metadata: Metadata = { title: "New product" };

async function loadOptions() {
  await requireAdmin();
  return getProductEditorOptions();
}

export default async function NewProductPage() {
  await requireAdminPage();
  const options = await loadOptions();
  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="New product"
        description="Starts as a draft. Publish when the details, variants, and images are ready."
      />
      <ProductEditor
        productId={null}
        initial={{ ...EMPTY_PRODUCT, categoryId: options.categories[0]?.id ?? "" }}
        options={options}
        cloudinaryEnabled={getCloudinaryConfig() !== null}
      />
    </div>
  );
}
