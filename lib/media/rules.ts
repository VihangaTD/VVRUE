/**
 * Media library rules shared by the uploader (UX checks) and the server
 * (authoritative checks after Cloudinary reports the real file).
 */

export const MEDIA_RULES = {
  image: {
    formats: ["jpg", "jpeg", "png", "webp", "avif", "gif"] as const,
    mimeTypes: ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"] as const,
    maxBytes: 15 * 1024 * 1024,
  },
  video: {
    formats: ["mp4", "webm", "mov"] as const,
    mimeTypes: ["video/mp4", "video/webm", "video/quicktime"] as const,
    maxBytes: 100 * 1024 * 1024,
  },
} as const;

export type MediaKind = keyof typeof MEDIA_RULES;

/** Files accepted by the file picker / drop zone. */
export const ACCEPT_ATTRIBUTE = [
  ...MEDIA_RULES.image.mimeTypes,
  ...MEDIA_RULES.video.mimeTypes,
].join(",");

/** Max files per upload batch. */
export const MAX_FILES_PER_BATCH = 20;

export const DEFAULT_FOLDERS = [
  "products",
  "collections",
  "editorial",
  "homepage",
  "uncategorized",
] as const;

export function kindForMimeType(mimeType: string): MediaKind | null {
  if ((MEDIA_RULES.image.mimeTypes as readonly string[]).includes(mimeType)) return "image";
  if ((MEDIA_RULES.video.mimeTypes as readonly string[]).includes(mimeType)) return "video";
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Reason a file can't be uploaded, or null. Client-side pre-check only. */
export function checkFile(file: { type: string; size: number }): string | null {
  const kind = kindForMimeType(file.type);
  if (!kind) return "Unsupported file type. Use JPG, PNG, WebP, AVIF, GIF, MP4, WebM, or MOV.";
  if (file.size > MEDIA_RULES[kind].maxBytes) {
    return `Too large. ${kind === "image" ? "Images" : "Videos"} can be up to ${formatBytes(MEDIA_RULES[kind].maxBytes)}.`;
  }
  if (file.size === 0) return "The file is empty.";
  return null;
}

/** Server-side check of what Cloudinary actually stored. */
export function checkStoredAsset(asset: {
  resourceType: string;
  format: string | null | undefined;
  bytes: number | null | undefined;
}): string | null {
  const kind: MediaKind | null =
    asset.resourceType === "image" ? "image" : asset.resourceType === "video" ? "video" : null;
  if (!kind) return "Unsupported resource type.";
  const format = (asset.format ?? "").toLowerCase();
  if (!(MEDIA_RULES[kind].formats as readonly string[]).includes(format)) {
    return `Format "${format || "unknown"}" isn't allowed.`;
  }
  if (!asset.bytes || asset.bytes > MEDIA_RULES[kind].maxBytes)
    return "File is larger than allowed.";
  return null;
}

/** Folder names: 1–3 lowercase segments, e.g. "products" or "products/tees". */
export const FOLDER_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?(?:\/[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?){0,2}$/;

export function normalizeFolder(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) =>
      segment
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, ""),
    )
    .filter(Boolean)
    .slice(0, 3)
    .join("/");
}

/**
 * Delivery URL for a thumbnail. Cloudinary URLs get an on-the-fly
 * transformation (crop, auto format/quality); other URLs are used as is.
 */
export function thumbnailUrl(
  url: string,
  {
    width = 320,
    height = 320,
    video = false,
  }: { width?: number; height?: number; video?: boolean } = {},
): string {
  const match = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/(?:image|video)\/upload\/)(.+)$/.exec(
    url,
  );
  if (!match) return url;
  const transform = `c_fill,w_${width},h_${height},f_auto,q_auto${video ? ",so_0" : ""}`;
  const rest = video ? match[2]!.replace(/\.[a-z0-9]+$/i, ".jpg") : match[2];
  return `${match[1]}${transform}/${rest}`;
}
