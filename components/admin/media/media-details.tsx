"use client";

import { Archive, ArchiveRestore, Copy, ExternalLink, Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  archiveMediaAction,
  deleteMediaAction,
  getMediaUsageAction,
  restoreMediaAction,
  updateMediaAction,
} from "@/lib/actions/admin-media";
import { formatDateTime } from "@/lib/format/date";
import { formatBytes, FOLDER_PATTERN, normalizeFolder } from "@/lib/media/rules";
import type { MediaItem } from "@/lib/services/media";

type Usage = Array<{ kind: string; label: string; href: string | null }>;

function Meta({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-2 py-1.5 text-xs">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-all">{value}</dd>
    </div>
  );
}

function DetailsBody({
  item,
  onChanged,
  onDeleted,
}: {
  item: MediaItem;
  onChanged: (item: MediaItem) => void;
  onDeleted: (id: string) => void;
}) {
  const [alt, setAlt] = useState(item.alt ?? "");
  const [folder, setFolder] = useState(item.folder ?? "uncategorized");
  const [saving, setSaving] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [usageError, setUsageError] = useState(false);
  const normalizedFolder = normalizeFolder(folder);
  const dirty = alt !== (item.alt ?? "") || normalizedFolder !== (item.folder ?? "uncategorized");
  const isVideo = item.resourceType === "VIDEO";

  useEffect(() => {
    let cancelled = false;
    void getMediaUsageAction({ id: item.id }).then((result) => {
      if (cancelled) return;
      // Never guess "unused" when the check failed: deleting stays disabled.
      setUsageError(!result.ok);
      setUsage(result.ok ? result.data : null);
    });
    return () => {
      cancelled = true;
    };
  }, [item.id, item.usageCount]);

  const save = async () => {
    if (!FOLDER_PATTERN.test(normalizedFolder)) {
      toast.error("Folder names use letters, numbers, and dashes (up to 3 levels).");
      return;
    }
    setSaving(true);
    const result = await updateMediaAction({
      id: item.id,
      alt: alt.trim() || null,
      folder: normalizedFolder,
    });
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Saved");
    onChanged(result.data);
  };

  return (
    <div className="space-y-5 px-4 pb-6">
      <div className="overflow-hidden border border-border bg-muted">
        {isVideo ? (
          <video src={item.url} controls preload="metadata" className="max-h-72 w-full bg-black" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- admin preview of the stored asset
          <img src={item.url} alt={item.alt ?? ""} className="max-h-72 w-full object-contain" />
        )}
      </div>

      <div className="space-y-3">
        {!isVideo ? (
          <div className="space-y-1">
            <label htmlFor="media-alt" className="block text-xs font-medium">
              Alt text
            </label>
            <Textarea
              id="media-alt"
              value={alt}
              onChange={(event) => setAlt(event.target.value)}
              maxLength={250}
              rows={2}
              placeholder="Describe what's in the image for people using screen readers"
              className="bg-card"
            />
            <p className="text-[0.8125rem] text-muted-foreground">
              Used wherever this file appears unless a product sets its own.
            </p>
          </div>
        ) : null}
        <div className="space-y-1">
          <label htmlFor="media-folder" className="block text-xs font-medium">
            Folder
          </label>
          <Input
            id="media-folder"
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            className="bg-card"
            aria-invalid={!FOLDER_PATTERN.test(normalizedFolder) ? true : undefined}
          />
        </div>
        <Button onClick={save} disabled={!dirty || saving} size="sm">
          {saving ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          Save changes
        </Button>
      </div>

      <dl className="divide-y divide-border border-y border-border">
        <Meta label="Type" value={`${item.resourceType.toLowerCase()} · ${item.format ?? "?"}`} />
        {item.width && item.height ? (
          <Meta label="Dimensions" value={`${item.width} × ${item.height}`} />
        ) : null}
        {item.durationSeconds ? (
          <Meta label="Duration" value={`${item.durationSeconds.toFixed(1)} s`} />
        ) : null}
        {item.bytes ? <Meta label="Size" value={formatBytes(item.bytes)} /> : null}
        <Meta label="Stored in" value={`${item.provider.toLowerCase()} · ${item.storageKey}`} />
        {item.originalFilename ? (
          <Meta label="Original name" value={item.originalFilename} />
        ) : null}
        <Meta label="Added" value={formatDateTime(item.createdAt)} />
      </dl>

      <section aria-labelledby="media-usage" className="space-y-2">
        <h3 id="media-usage" className="text-xs font-medium">
          Used in
        </h3>
        {usageError ? (
          <p role="alert" className="text-xs text-destructive">
            Couldn&apos;t check where this file is used. Reopen it to try again.
          </p>
        ) : usage === null ? (
          <p className="text-xs text-muted-foreground">Checking…</p>
        ) : usage.length === 0 ? (
          <p className="text-xs text-muted-foreground">Not used anywhere. Safe to delete.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {usage.map((use, index) => (
              <li key={`${use.kind}-${use.label}-${index}`} className="flex gap-2">
                <span className="w-20 shrink-0 text-muted-foreground">{use.kind}</span>
                {use.href ? (
                  <Link href={use.href} className="underline underline-offset-2">
                    {use.label}
                  </Link>
                ) : (
                  <span>{use.label}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(item.url);
            toast.success("URL copied");
          }}
        >
          <Copy aria-hidden="true" data-icon="inline-start" />
          Copy URL
        </Button>
        <Button asChild variant="outline" size="sm">
          <a href={item.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden="true" data-icon="inline-start" />
            Open
          </a>
        </Button>
        {item.status === "ACTIVE" ? (
          <ConfirmDialog
            trigger={
              <Button variant="outline" size="sm">
                <Archive aria-hidden="true" data-icon="inline-start" />
                Archive
              </Button>
            }
            title="Archive this file?"
            description={
              <>
                <p>Archived files are hidden from the library and pickers.</p>
                {item.usageCount > 0 ? (
                  <p>It stays visible where it&apos;s already used ({item.usageCount}).</p>
                ) : null}
                <p>You can restore it at any time.</p>
              </>
            }
            confirmLabel="Archive"
            onConfirm={async () => {
              const result = await archiveMediaAction({ id: item.id });
              if (!result.ok) {
                toast.error(result.error);
                return false;
              }
              toast.success("Archived");
              onChanged(result.data);
            }}
          />
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              const result = await restoreMediaAction({ id: item.id });
              if (!result.ok) return void toast.error(result.error);
              toast.success("Restored");
              onChanged(result.data);
            }}
          >
            <ArchiveRestore aria-hidden="true" data-icon="inline-start" />
            Restore
          </Button>
        )}
        <ConfirmDialog
          trigger={
            <Button variant="destructive" size="sm" disabled={usage === null || usage.length > 0}>
              <Trash2 aria-hidden="true" data-icon="inline-start" />
              Delete
            </Button>
          }
          title="Delete permanently?"
          description={
            <>
              <p>
                This removes the file from the library
                {item.provider === "CLOUDINARY" ? " and from Cloudinary" : ""}. This can&apos;t be
                undone.
              </p>
            </>
          }
          confirmLabel="Delete"
          destructive
          onConfirm={async () => {
            const result = await deleteMediaAction({ id: item.id });
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            if (result.data.storageCleanup === "failed") {
              toast.warning("Removed from the library, but Cloudinary didn't confirm the delete.");
            } else {
              toast.success("Deleted");
            }
            onDeleted(item.id);
          }}
        />
      </div>
      {usage && usage.length > 0 ? (
        <p className="text-[0.8125rem] text-muted-foreground">
          Files in use can&apos;t be deleted. Replace them where they&apos;re used, or archive them.
        </p>
      ) : null}
    </div>
  );
}

/** Side panel for one asset. Re-keyed per asset so edits never leak between files. */
export function MediaDetails({
  item,
  onClose,
  onChanged,
  onDeleted,
}: {
  item: MediaItem | null;
  onClose: () => void;
  onChanged: (item: MediaItem) => void;
  onDeleted: (id: string) => void;
}) {
  return (
    <Sheet open={item !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader className="px-4">
          <SheetTitle className="truncate pr-8 text-base">
            {item?.originalFilename ?? item?.storageKey.split("/").pop() ?? "Media"}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {item?.status === "ARCHIVED" ? "Archived" : (item?.folder ?? "")}
          </SheetDescription>
        </SheetHeader>
        {item ? (
          <DetailsBody
            key={`${item.id}-${item.status}`}
            item={item}
            onChanged={onChanged}
            onDeleted={onDeleted}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
