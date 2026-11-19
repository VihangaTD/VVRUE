import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ContentNav } from "@/components/admin/content/content-nav";
import { PageEditor } from "@/components/admin/content/page-editor";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { getPageForEditor, listSizeGuideOptions } from "@/lib/services/admin-pages";

export const metadata: Metadata = { title: "Edit page" };

async function load(id: string) {
  await requireAdmin();
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return null;
  const [page, sizeGuides] = await Promise.all([getPageForEditor(id), listSizeGuideOptions()]);
  return page ? { page, sizeGuides } : null;
}

export default async function EditContentPage({ params }: PageProps<"/admin/content/pages/[id]">) {
  await requireAdminPage();
  const data = await load((await params).id);
  if (!data) notFound();
  const { page, sizeGuides } = data;
  return (
    <div className="space-y-4">
      <AdminPageHeader
        title={page.values.title}
        description={`/pages/${page.slug}${page.standard ? " · standard page" : ""}`}
      />
      <ContentNav current="pages" />
      <PageEditor {...page} sizeGuides={sizeGuides} />
    </div>
  );
}
