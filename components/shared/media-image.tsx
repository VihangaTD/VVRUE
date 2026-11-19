"use client";

import Image, { type ImageProps } from "next/image";

import { cloudinaryLoader, isCloudinaryUrl } from "@/lib/cloudinary/url";

/**
 * next/image wrapper for MediaAsset URLs.
 * - Cloudinary URLs are resized/encoded by Cloudinary (f_auto, q_auto, w_*).
 * - Vector files (local demo illustrations) are served as-is.
 * - Other raster images go through Next's optimizer (AVIF/WebP).
 * Client component only because a custom loader is a function prop.
 */
export function MediaImage({ src, alt, ...props }: ImageProps & { src: string }) {
  const isVector = src.split("?")[0]?.toLowerCase().endsWith(".svg") ?? false;
  const cloudinary = isCloudinaryUrl(src);
  return (
    <Image
      src={src}
      alt={alt}
      loader={cloudinary ? cloudinaryLoader : undefined}
      unoptimized={isVector || props.unoptimized}
      {...props}
    />
  );
}
