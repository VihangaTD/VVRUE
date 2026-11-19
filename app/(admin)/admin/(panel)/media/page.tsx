import type { Metadata } from "next";

import { MediaLibrary, type MediaFilters } from "@/components/admin/media/media-library";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminPagination } from "@/components/admin/pagination";
import { requireAdmin, requireAdminPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { getCloudinaryConfig } from "@/lib/media/cloudinary";
import { DEFAULT_FOLDERS } from "@/lib/media/rules";
import { listMedia, listMediaFolders, mediaListSelect, toMediaItem } from "@/lib/services/media";

export const metadata: Metadata = { title: "Media Library" };

const PAGE_SIZE = 48;

async function loadLibrary(filters: MediaFilters, page: number, assetId: string | null) {
  await requireAdmin();
  const [list, folders, asset] = await Promise.all([
    listMedia({
      status: filters.status,
      folder: filters.folder || null,
      kind: filters.kind || undefined,
      q: filters.q || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    listMediaFolders(),
    assetId && /^[a-z0-9]{1,64}$/i.test(assetId)
      ? prisma.mediaAsset.findUnique({ where: { id: assetId }, select: mediaListSelect })
      : null,
  ]);
  const uploadFolders = [
    ...new Set([
      ...DEFAULT_FOLDERS,
      ...folders.flatMap((entry) => (entry.folder ? [entry.folder] : [])),
    ]),
  ].sort();
  return { list, folders, uploadFolders, asset: asset ? toMediaItem(asset) : null };
}

export default async function MediaPage({ searchParams }: PageProps<"/admin/media">) {
  await requireAdminPage();
  const params = await searchParams;
  const text = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const filters: MediaFilters = {
    status: text("status") === "ARCHIVED" ? "ARCHIVED" : "ACTIVE",
    folder: text("folder").slice(0, 120),
    kind:
      text("kind") === "IMAGE" || text("kind") === "VIDEO"
        ? (text("kind") as "IMAGE" | "VIDEO")
        : "",
    q: text("q").slice(0, 100),
  };
  const page = Math.max(1, Number(text("page")) || 1);
  const data = await loadLibrary(filters, page, text("asset") || null);
  const cloudinaryEnabled = getCloudinaryConfig() !== null;

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Media Library"
        description={`${data.list.total} ${filters.status === "ARCHIVED" ? "archived" : ""} file${data.list.total === 1 ? "" : "s"}. Uploads go directly to Cloudinary; their IDs and metadata are stored here.`}
      />
      <MediaLibrary
        key={JSON.stringify(filters)}
        items={data.list.items}
        filters={filters}
        folders={data.folders}
        uploadFolders={data.uploadFolders}
        cloudinaryEnabled={cloudinaryEnabled}
        openAsset={data.asset}
      />
      <AdminPagination
        page={data.list.page}
        pageCount={data.list.pageCount}
        total={data.list.total}
        pageSize={data.list.pageSize}
        pathname="/admin/media"
        searchParams={params}
      />
    </div>
  );
}
