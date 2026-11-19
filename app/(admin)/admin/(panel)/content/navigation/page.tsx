import type { Metadata } from "next";

import { ContentNav } from "@/components/admin/content/content-nav";
import { NavigationEditor } from "@/components/admin/content/navigation-editor";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { getDocumentState } from "@/lib/services/cms";

export const metadata: Metadata = { title: "Navigation" };

async function load() {
  await requireAdmin();
  return getDocumentState("navigation");
}

export default async function NavigationContentPage() {
  await requireAdminPage();
  const state = await load();
  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Navigation"
        description="Header and footer menus. Changes appear on every page once published."
      />
      <ContentNav current="navigation" />
      <NavigationEditor value={state.value} published={state.published} status={state} />
    </div>
  );
}
