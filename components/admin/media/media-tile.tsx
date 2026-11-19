"use client";

import { Check, Film, TriangleAlert } from "lucide-react";

import { thumbnailUrl } from "@/lib/media/rules";
import type { MediaItem } from "@/lib/services/media";
import { cn } from "@/lib/utils";

export function MediaThumb({
  item,
  size = 320,
  className,
}: {
  item: MediaItem;
  size?: number;
  className?: string;
}) {
  const video = item.resourceType === "VIDEO";
  const src = thumbnailUrl(item.url, { width: size, height: size, video });
  const isCloudinary = src !== item.url;
  if (video && !isCloudinary) {
    return (
      <video
        src={item.url}
        muted
        preload="metadata"
        className={cn("size-full object-cover", className)}
        aria-hidden="true"
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- admin thumbnails use Cloudinary transforms directly
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      className={cn("size-full object-cover", className)}
    />
  );
}

/** One grid cell. In picker mode it toggles selection; otherwise it opens details. */
export function MediaTile({
  item,
  selected = false,
  selectable = false,
  disabled = false,
  onActivate,
}: {
  item: MediaItem;
  selected?: boolean;
  selectable?: boolean;
  disabled?: boolean;
  onActivate: (item: MediaItem) => void;
}) {
  const label = item.alt || item.originalFilename || item.storageKey.split("/").pop() || "Untitled";
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onActivate(item)}
      aria-pressed={selectable ? selected : undefined}
      aria-label={`${selectable ? (selected ? "Deselect" : "Select") : "Open"} ${label}`}
      className={cn(
        "group relative block w-full overflow-hidden border bg-card text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected
          ? "border-foreground ring-1 ring-foreground"
          : "border-border hover:border-foreground/40",
        disabled && "cursor-not-allowed opacity-40",
      )}
    >
      <div className="relative aspect-square bg-muted">
        <MediaThumb item={item} />
        {item.resourceType === "VIDEO" ? (
          <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 bg-background/90 px-1.5 py-0.5 text-[0.75rem] font-medium">
            <Film aria-hidden="true" className="size-3" />
            {item.durationSeconds ? `${Math.round(item.durationSeconds)}s` : "Video"}
          </span>
        ) : null}
        {selectable ? (
          <span
            className={cn(
              "absolute top-1.5 right-1.5 grid size-6 place-items-center border",
              selected
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-background/90",
            )}
            aria-hidden="true"
          >
            {selected ? <Check className="size-3.5" /> : null}
          </span>
        ) : null}
      </div>
      <div className="space-y-0.5 p-2">
        <p className="truncate text-xs font-medium">{label}</p>
        <p className="flex items-center gap-1.5 truncate text-[0.8125rem] text-muted-foreground">
          {item.resourceType === "IMAGE" && !item.alt ? (
            <span className="inline-flex items-center gap-0.5 text-highlight">
              <TriangleAlert aria-hidden="true" className="size-3" /> No alt
            </span>
          ) : null}
          <span className="truncate">{item.folder ?? "—"}</span>
          {item.usageCount > 0 ? (
            <span className="ml-auto shrink-0">Used ×{item.usageCount}</span>
          ) : null}
        </p>
      </div>
    </button>
  );
}
