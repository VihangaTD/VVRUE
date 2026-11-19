/**
 * Cloudinary delivery URL helpers. Pure string functions with no secrets, so
 * they're safe on the client. Upload/signing lives server-side (media stage).
 *
 * Any MediaAsset whose URL points at res.cloudinary.com automatically gets
 * f_auto (AVIF/WebP), q_auto, and width-based resizing; other URLs are left
 * to Next's own image optimizer.
 */

const CLOUDINARY_HOST = "res.cloudinary.com";

export function isCloudinaryUrl(url: string): boolean {
  try {
    return new URL(url).hostname === CLOUDINARY_HOST;
  } catch {
    return false;
  }
}

type TransformOptions = {
  width?: number;
  height?: number;
  quality?: number | "auto";
  crop?: "limit" | "fill" | "fit";
  /** Focal point for `fill` crops. */
  gravity?: "auto" | "center" | "face";
};

function transformation({
  width,
  height,
  quality = "auto",
  crop = "limit",
  gravity,
}: TransformOptions) {
  return [
    "f_auto",
    `q_${quality}`,
    `c_${crop}`,
    width ? `w_${Math.round(width)}` : null,
    height ? `h_${Math.round(height)}` : null,
    gravity && crop === "fill" ? `g_${gravity}` : null,
  ]
    .filter(Boolean)
    .join(",");
}

/** Inserts a transformation right after `/upload/`, keeping any existing ones after it. */
export function cloudinaryImageUrl(url: string, options: TransformOptions = {}): string {
  if (!isCloudinaryUrl(url)) return url;
  return url.replace(/\/(image|video)\/upload\//, (match) => `${match}${transformation(options)}/`);
}

/** Poster frame (first frame, auto format) for a Cloudinary video URL. */
export function cloudinaryVideoPoster(url: string): string | null {
  if (!isCloudinaryUrl(url) || !url.includes("/video/upload/")) return null;
  return url
    .replace("/video/upload/", "/video/upload/so_0,f_auto,q_auto,c_limit,w_1600/")
    .replace(/\.[a-z0-9]+(\?.*)?$/i, ".jpg");
}

/** Adaptive-quality delivery URL for a Cloudinary video. */
export function cloudinaryVideoUrl(url: string, width = 1600): string {
  if (!isCloudinaryUrl(url)) return url;
  return url.replace("/video/upload/", `/video/upload/f_auto,q_auto,c_limit,w_${width}/`);
}

/** next/image loader for Cloudinary sources. */
export function cloudinaryLoader({
  src,
  width,
  quality,
}: {
  src: string;
  width: number;
  quality?: number;
}) {
  return cloudinaryImageUrl(src, { width, quality: quality ?? "auto" });
}
