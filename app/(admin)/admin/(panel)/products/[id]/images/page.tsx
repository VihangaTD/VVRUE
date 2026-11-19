import { redirect } from "next/navigation";

import { requireAdminPage } from "@/lib/auth/guards";

/** Images are edited in the product editor now; keep old links working. */
export default async function ProductImagesPage({
  params,
}: PageProps<"/admin/products/[id]/images">) {
  await requireAdminPage();
  const { id } = await params;
  redirect(`/admin/products/${encodeURIComponent(id)}/edit#images`);
}
