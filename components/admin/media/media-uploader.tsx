"use client";

import { CheckCircle2, CircleAlert, CloudUpload, Film, Loader2 } from "lucide-react";
import { useId, useRef, useState } from "react";

import { useMediaUpload } from "@/components/admin/media/use-media-upload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  ACCEPT_ATTRIBUTE,
  formatBytes,
  FOLDER_PATTERN,
  MEDIA_RULES,
  normalizeFolder,
} from "@/lib/media/rules";
import type { MediaItem } from "@/lib/services/media";
import { cn } from "@/lib/utils";

const STATUS_LABEL = {
  queued: "Waiting",
  uploading: "Uploading",
  verifying: "Verifying",
  done: "Added",
  error: "Failed",
} as const;

/**
 * Drag-and-drop / click uploader with per-file progress. Files go straight
 * from the browser to Cloudinary using server-signed tickets.
 */
export function MediaUploader({
  folders,
  defaultFolder = "uncategorized",
  enabled,
  onUploaded,
}: {
  folders: string[];
  defaultFolder?: string;
  enabled: boolean;
  onUploaded?: (item: MediaItem) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [folder, setFolder] = useState(defaultFolder);
  const [newFolder, setNewFolder] = useState("");
  const [dragging, setDragging] = useState(false);
  const targetFolder = folder === "__new" ? normalizeFolder(newFolder) : folder;
  const folderValid = FOLDER_PATTERN.test(targetFolder);
  const { entries, addFiles, clearFinished } = useMediaUpload({ folder: targetFolder, onUploaded });
  const hasFinished = entries.some((entry) => entry.status === "done" || entry.status === "error");

  const accept = (files: FileList | null) => {
    if (!files || files.length === 0 || !enabled || !folderValid) return;
    void addFiles(files);
  };

  if (!enabled) {
    return (
      <div className="border border-dashed border-border bg-card p-4 text-sm">
        <p className="font-medium">Uploads are off: Cloudinary isn&apos;t configured.</p>
        <p className="mt-1 text-muted-foreground">
          Set <code className="font-mono text-xs">CLOUDINARY_CLOUD_NAME</code>,{" "}
          <code className="font-mono text-xs">CLOUDINARY_API_KEY</code>, and{" "}
          <code className="font-mono text-xs">CLOUDINARY_API_SECRET</code>, then restart. Existing
          files below can still be organised.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <label htmlFor={`${id}-folder`} className="block text-xs font-medium">
            Upload to folder
          </label>
          <select
            id={`${id}-folder`}
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            className="h-10 w-full border border-input bg-card px-3 text-sm sm:w-56"
          >
            {folders.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
            <option value="__new">New folder…</option>
          </select>
        </div>
        {folder === "__new" ? (
          <div className="space-y-1">
            <label htmlFor={`${id}-new`} className="block text-xs font-medium">
              Folder name
            </label>
            <Input
              id={`${id}-new`}
              value={newFolder}
              onChange={(event) => setNewFolder(event.target.value)}
              placeholder="e.g. lookbook/autumn"
              className="bg-card sm:w-56"
              aria-invalid={newFolder && !folderValid ? true : undefined}
            />
          </div>
        ) : null}
      </div>

      <div
        role="button"
        tabIndex={0}
        aria-describedby={`${id}-rules`}
        aria-disabled={!folderValid}
        onClick={() => folderValid && inputRef.current?.click()}
        onKeyDown={(event) => {
          if ((event.key === "Enter" || event.key === " ") && folderValid) {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          accept(event.dataTransfer.files);
        }}
        className={cn(
          "flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 border-2 border-dashed px-4 py-6 text-center transition-colors outline-none focus-visible:border-ring",
          dragging
            ? "border-highlight bg-highlight/5"
            : "border-border bg-card hover:border-foreground/40",
          !folderValid && "cursor-not-allowed opacity-60",
        )}
      >
        <CloudUpload aria-hidden="true" className="size-7 text-muted-foreground" />
        <p className="text-sm font-medium">Drop files here or click to browse</p>
        <p id={`${id}-rules`} className="text-xs text-muted-foreground">
          Images (JPG, PNG, WebP, AVIF, GIF) up to {formatBytes(MEDIA_RULES.image.maxBytes)} · Video
          (MP4, WebM, MOV) up to {formatBytes(MEDIA_RULES.video.maxBytes)}
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTRIBUTE}
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose files to upload"
          onChange={(event) => {
            accept(event.target.files);
            event.target.value = "";
          }}
        />
      </div>

      {entries.length > 0 ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {entries.filter((entry) => entry.status === "done").length} of {entries.length}{" "}
              uploaded
            </p>
            <Button variant="ghost" size="sm" onClick={clearFinished} disabled={!hasFinished}>
              Clear finished
            </Button>
          </div>
          <ul
            className="divide-y divide-border border border-border bg-card"
            aria-label="Upload queue"
          >
            {entries.map((entry) => (
              <li key={entry.key} className="flex items-center gap-3 p-2">
                <div className="grid size-12 shrink-0 place-items-center overflow-hidden bg-muted">
                  {entry.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                    <img src={entry.previewUrl} alt="" className="size-full object-cover" />
                  ) : (
                    <Film aria-hidden="true" className="size-5 text-muted-foreground" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm">{entry.name}</p>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 text-xs",
                        entry.status === "error"
                          ? "text-destructive"
                          : entry.status === "done"
                            ? "text-success"
                            : "text-muted-foreground",
                      )}
                    >
                      {entry.status === "done" ? (
                        <CheckCircle2 aria-hidden="true" className="size-3.5" />
                      ) : null}
                      {entry.status === "error" ? (
                        <CircleAlert aria-hidden="true" className="size-3.5" />
                      ) : null}
                      {entry.status === "uploading" || entry.status === "verifying" ? (
                        <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                      ) : null}
                      {STATUS_LABEL[entry.status]}
                      {entry.status === "uploading" ? ` ${entry.progress}%` : ""}
                    </span>
                  </div>
                  {entry.status === "error" ? (
                    <p className="text-xs text-destructive">{entry.error}</p>
                  ) : (
                    <Progress
                      value={entry.progress}
                      className="h-1"
                      aria-label={`Upload progress for ${entry.name}`}
                    />
                  )}
                  <p className="text-[0.8125rem] text-muted-foreground">
                    {formatBytes(entry.size)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
