import type { Metadata } from "next";

import { ContentNav } from "@/components/admin/content/content-nav";
import { AnnouncementsEditor } from "@/components/admin/content/announcements-editor";
import { AdminPageHeader } from "@/components/admin/page-header";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { getDocumentState } from "@/lib/services/cms";

export const metadata: Metadata = { title: "Announcement bar" };

async function load() {
  await requireAdmin();
  return getDocumentState("announcements");
}

export default async function AnnouncementsContentPage() {
  await requireAdminPage();
  const state = await load();
  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Announcement bar"
        description="Short messages in the strip above the header. Schedule them, link them, and preview before publishing."
      />
      <ContentNav current="announcements" />
      <AnnouncementsEditor value={state.value} published={state.published} status={state} />
    </div>
  );
}
