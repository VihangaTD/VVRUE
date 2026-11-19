import { getImageProps } from "next/image";

import { cloudinaryLoader, isCloudinaryUrl } from "@/lib/cloudinary/url";
import { cn } from "@/lib/utils";

export type ImageSource = { url: string; width: number | null; height: number | null };

type ArtDirectedImageProps = {
  desktop: ImageSource;
  /** Optional portrait crop served below `breakpoint`. */
  mobile?: ImageSource | null;
  alt: string;
  priority?: boolean;
  breakpoint?: number;
  className?: string;
  sizes?: string;
};

function propsFor(source: ImageSource, alt: string, sizes: string, priority: boolean) {
  const cloudinary = isCloudinaryUrl(source.url);
  return getImageProps({
    src: source.url,
    alt,
    width: source.width ?? 1600,
    height: source.height ?? 1000,
    sizes,
    priority,
    quality: 80,
    ...(cloudinary ? { loader: cloudinaryLoader } : {}),
    unoptimized: source.url.toLowerCase().endsWith(".svg"),
  }).props;
}

/**
 * Responsive <picture> with a separate small-screen crop (art direction),
 * generated server-side so only the matching file is downloaded.
 */
export function ArtDirectedImage({
  desktop,
  mobile,
  alt,
  priority = false,
  breakpoint = 768,
  className,
  sizes = "100vw",
}: ArtDirectedImageProps) {
  const desktopProps = propsFor(desktop, alt, sizes, priority);
  const mobileProps = mobile ? propsFor(mobile, alt, sizes, priority) : null;
  const { srcSet: desktopSrcSet, ...imgProps } = desktopProps;

  return (
    <picture>
      {mobileProps ? (
        <source
          media={`(max-width: ${breakpoint - 1}px)`}
          srcSet={mobileProps.srcSet}
          sizes={sizes}
        />
      ) : null}
      <source
        media={`(min-width: ${mobileProps ? breakpoint : 0}px)`}
        srcSet={desktopSrcSet}
        sizes={sizes}
      />
      {/* eslint-disable-next-line jsx-a11y/alt-text -- alt is included in imgProps */}
      <img {...imgProps} className={cn("size-full object-cover", className)} />
    </picture>
  );
}
