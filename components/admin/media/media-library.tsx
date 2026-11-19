"use client";

import { ImageOff, Search, Upload } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import { MediaDetails } from "@/components/admin/media/media-details";
import { MediaTile } from "@/components/admin/media/media-tile";
import { MediaUploader } from "@/components/admin/media/media-uploader";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MediaItem } from "@/lib/services/media";
import { cn } from "@/lib/utils";

export type MediaFilters = {
  status: "ACTIVE" | "ARCHIVED";
  folder: string;
  kind: "" | "IMAGE" | "VIDEO";
  q: string;
};

/**
 * Media library body: filters (in the URL), upload panel, grid, and the
 * details sheet. Changes made in the sheet update the grid immediately.
 */
export function MediaLibrary({
  items,
  filters,
  folders,
  uploadFolders,
  cloudinaryEnabled,
  openAsset,
}: {
  items: MediaItem[];
  filters: MediaFilters;
  folders: Array<{ folder: string | null; count: number }>;
  uploadFolders: string[];
  cloudinaryEnabled: boolean;
  openAsset: MediaItem | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [showUploader, setShowUploader] = useState(false);
  const [search, setSearch] = useState(filters.q);
  const [overrides, setOverrides] = useState<Map<string, MediaItem>>(new Map());
  const [deleted, setDeleted] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(openAsset?.id ?? null);

  // Fresh server data replaces local edits.
  const [sourceItems, setSourceItems] = useState(items);
  if (sourceItems !== items) {
    setSourceItems(items);
    setOverrides(new Map());
    setDeleted(new Set());
  }

  const visible = useMemo(
    () =>
      items
        .filter((item) => !deleted.has(item.id))
        .map((item) => overrides.get(item.id) ?? item)
        .filter((item) => item.status === filters.status),
    [items, deleted, overrides, filters.status],
  );
  const selected =
    (selectedId &&
      (overrides.get(selectedId) ??
        items.find((item) => item.id === selectedId) ??
        (openAsset?.id === selectedId ? openAsset : null))) ||
    null;

  const setFilter = (changes: Partial<MediaFilters>) => {
    const next = { ...filters, ...changes };
    const params = new URLSearchParams();
    if (next.status !== "ACTIVE") params.set("status", next.status);
    if (next.folder) params.set("folder", next.folder);
    if (next.kind) params.set("kind", next.kind);
    if (next.q) params.set("q", next.q);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const onUploaded = useCallback(() => router.refresh(), [router]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div
          className="inline-flex border border-border bg-card p-0.5"
          role="group"
          aria-label="Status"
        >
          {(["ACTIVE", "ARCHIVED"] as const).map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={filters.status === status}
              onClick={() => setFilter({ status })}
              className={cn(
                "h-8 px-3 text-xs font-medium",
                filters.status === status
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {status === "ACTIVE" ? "Library" : "Archived"}
            </button>
          ))}
        </div>
        <label htmlFor="media-folder-filter" className="sr-only">
          Folder
        </label>
        <select
          id="media-folder-filter"
          value={filters.folder}
          onChange={(event) => setFilter({ folder: event.target.value })}
          className="h-9 border border-input bg-card px-2 text-sm"
        >
          <option value="">All folders</option>
          {folders
            .filter((entry) => entry.folder)
            .map((entry) => (
              <option key={entry.folder} value={entry.folder ?? ""}>
                {entry.folder} ({entry.count})
              </option>
            ))}
        </select>
        <label htmlFor="media-kind-filter" className="sr-only">
          Type
        </label>
        <select
          id="media-kind-filter"
          value={filters.kind}
          onChange={(event) => setFilter({ kind: event.target.value as MediaFilters["kind"] })}
          className="h-9 border border-input bg-card px-2 text-sm"
        >
          <option value="">Images & video</option>
          <option value="IMAGE">Images</option>
          <option value="VIDEO">Video</option>
        </select>
        <form
          role="search"
          className="flex min-w-0 flex-1 gap-2 sm:max-w-xs"
          onSubmit={(event) => {
            event.preventDefault();
            setFilter({ q: search.trim() });
          }}
        >
          <label htmlFor="media-search" className="sr-only">
            Search media
          </label>
          <Input
            id="media-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Alt text or file name"
            className="h-9 bg-card"
          />
          <Button
            type="submit"
            variant="outline"
            size="icon-sm"
            className="size-9 shrink-0"
            aria-label="Search"
          >
            <Search aria-hidden="true" />
          </Button>
        </form>
        <Button
          className="ml-auto h-9"
          onClick={() => setShowUploader((value) => !value)}
          aria-expanded={showUploader}
        >
          <Upload aria-hidden="true" data-icon="inline-start" />
          Upload
        </Button>
      </div>

      {showUploader ? (
        <MediaUploader
          folders={uploadFolders}
          defaultFolder={filters.folder || "uncategorized"}
          enabled={cloudinaryEnabled}
          onUploaded={onUploaded}
        />
      ) : null}

      {visible.length === 0 ? (
        <EmptyState
          icon={ImageOff}
          title={
            filters.status === "ARCHIVED"
              ? "Nothing archived"
              : filters.q || filters.folder || filters.kind
                ? "No matches"
                : "No media yet"
          }
          description={
            filters.status === "ARCHIVED"
              ? "Archived files appear here and can be restored."
              : filters.q || filters.folder || filters.kind
                ? "Try another folder, type, or search."
                : "Upload product shots, editorial images, and video to use across the store."
          }
          action={
            filters.status === "ACTIVE" && !filters.q && !filters.folder && !filters.kind ? (
              <Button onClick={() => setShowUploader(true)}>Upload files</Button>
            ) : undefined
          }
        />
      ) : (
        <ul
          className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-7"
          aria-label="Media files"
        >
          {visible.map((item) => (
            <li key={item.id}>
              <MediaTile item={item} onActivate={(target) => setSelectedId(target.id)} />
            </li>
          ))}
        </ul>
      )}

      <MediaDetails
        item={selected}
        onClose={() => setSelectedId(null)}
        onChanged={(item) => {
          setOverrides((map) => new Map(map).set(item.id, item));
          // Folder/status moves can change what this view should list.
          router.refresh();
        }}
        onDeleted={(id) => {
          setDeleted((set) => new Set(set).add(id));
          setSelectedId(null);
          router.refresh();
        }}
      />
    </div>
  );
}
