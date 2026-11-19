import type { Metadata } from "next";

import { ContentNav } from "@/components/admin/content/content-nav";
import { FooterEditor } from "@/components/admin/content/footer-editor";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { getDocumentState } from "@/lib/services/cms";

export const metadata: Metadata = { title: "Footer" };

async function load() {
  await requireAdmin();
  return getDocumentState("footer");
}

export default async function FooterContentPage() {
  await requireAdminPage();
  const state = await load();
  return (
    <div className="space-y-4">
      <AdminPageHeader title="Footer" description="Footer copy shown on every page." />
      <ContentNav current="footer" />
      <FooterEditor value={state.value} published={state.published} status={state} />
    </div>
  );
}
