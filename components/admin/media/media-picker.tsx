"use client";

import { Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { MediaTile } from "@/components/admin/media/media-tile";
import { MediaUploader } from "@/components/admin/media/media-uploader";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { listMediaAction } from "@/lib/actions/admin-media";
import { DEFAULT_FOLDERS } from "@/lib/media/rules";
import type { MediaItem } from "@/lib/services/media";

type Folder = { folder: string | null; count: number };

/**
 * Choose existing library files (or upload new ones) without leaving the
 * page. Archived files never appear here.
 */
export function MediaPicker({
  open,
  onOpenChange,
  onSelect,
  kind = "IMAGE",
  excludeIds = [],
  defaultFolder = "products",
  cloudinaryEnabled,
  title = "Add from media library",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (items: MediaItem[]) => void;
  kind?: "IMAGE" | "VIDEO";
  excludeIds?: readonly string[];
  defaultFolder?: string;
  cloudinaryEnabled: boolean;
  title?: string;
}) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folder, setFolder] = useState("");
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Map<string, MediaItem>>(new Map());
  const [tab, setTab] = useState("library");
  const request = useRef(0);
  const excluded = new Set(excludeIds);

  useEffect(() => {
    if (!open) return;
    const current = ++request.current;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void listMediaAction({
        status: "ACTIVE",
        kind,
        folder: folder || null,
        q: submittedQuery || undefined,
        page,
        pageSize: 30,
      }).then((result) => {
        if (current !== request.current) return;
        setLoading(false);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
        setFolders(result.data.folders);
        setPageCount(result.data.pageCount);
        setItems((list) => (page === 1 ? result.data.items : [...list, ...result.data.items]));
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, kind, folder, submittedQuery, page]);

  const toggle = (item: MediaItem) =>
    setSelected((map) => {
      const next = new Map(map);
      if (next.has(item.id)) next.delete(item.id);
      else next.set(item.id, item);
      return next;
    });

  const close = (next: boolean) => {
    if (!next) {
      setSelected(new Map());
      setTab("library");
    }
    onOpenChange(next);
  };

  const uploadFolders = [
    ...new Set([
      ...DEFAULT_FOLDERS,
      ...folders.flatMap((entry) => (entry.folder ? [entry.folder] : [])),
    ]),
  ].sort();

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-4xl flex-col gap-3 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Select one or more {kind === "IMAGE" ? "images" : "videos"}.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
          <TabsList>
            <TabsTrigger value="library">Library</TabsTrigger>
            <TabsTrigger value="upload">Upload</TabsTrigger>
          </TabsList>
          <TabsContent value="library" className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <label htmlFor="picker-folder" className="sr-only">
                Folder
              </label>
              <select
                id="picker-folder"
                value={folder}
                onChange={(event) => {
                  setFolder(event.target.value);
                  setPage(1);
                }}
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
              <form
                role="search"
                className="flex flex-1 gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setSubmittedQuery(query.trim());
                  setPage(1);
                }}
              >
                <label htmlFor="picker-search" className="sr-only">
                  Search
                </label>
                <Input
                  id="picker-search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Alt text or file name"
                  className="h-9"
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
            </div>
            <div className="min-h-48 flex-1 overflow-y-auto" aria-busy={loading || undefined}>
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : items.length === 0 && !loading ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No files match. Try another folder or upload.
                </p>
              ) : (
                <ul
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5"
                  aria-label="Library files"
                >
                  {items.map((item) => (
                    <li key={item.id}>
                      <MediaTile
                        item={item}
                        selectable
                        selected={selected.has(item.id)}
                        disabled={excluded.has(item.id)}
                        onActivate={toggle}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {loading ? (
                <p className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" /> Loading…
                </p>
              ) : page < pageCount ? (
                <div className="flex justify-center py-3">
                  <Button variant="outline" size="sm" onClick={() => setPage((value) => value + 1)}>
                    Load more
                  </Button>
                </div>
              ) : null}
            </div>
          </TabsContent>
          <TabsContent value="upload" className="min-h-0 flex-1 overflow-y-auto">
            <MediaUploader
              folders={uploadFolders}
              defaultFolder={defaultFolder}
              enabled={cloudinaryEnabled}
              onUploaded={(item) => {
                if (item.resourceType !== kind) return;
                setItems((list) => [item, ...list.filter((entry) => entry.id !== item.id)]);
                setSelected((map) => new Map(map).set(item.id, item));
              }}
            />
          </TabsContent>
        </Tabs>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {selected.size} selected
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button
              disabled={selected.size === 0}
              onClick={() => {
                onSelect([...selected.values()]);
                close(false);
              }}
            >
              Add {selected.size > 0 ? selected.size : ""} {selected.size === 1 ? "file" : "files"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
