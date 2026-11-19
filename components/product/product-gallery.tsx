"use client";

import dynamic from "next/dynamic";
import { m } from "motion/react";
import { Expand } from "lucide-react";
import { useRef, useState } from "react";

import { EASE_OUT_EXPO } from "@/components/animations/easing";
import { MediaImage } from "@/components/shared/media-image";
import { cn } from "@/lib/utils";

/** The full-screen lightbox is only needed after a tap, so it loads on demand. */
const ProductLightbox = dynamic(
  () => import("@/components/product/product-lightbox").then((module) => module.ProductLightbox),
  { ssr: false },
);

export type GalleryImage = {
  id: string;
  url: string;
  alt: string;
  width: number;
  height: number;
  type: "FRONT" | "BACK" | "DETAIL" | "LIFESTYLE";
  color: string | null;
};

const TYPE_LABEL: Record<GalleryImage["type"], string> = {
  FRONT: "Front",
  BACK: "Back",
  DETAIL: "Detail",
  LIFESTYLE: "Lookbook",
};

/**
 * Desktop: an editorial stack of every shot with a cursor-following hover
 * zoom (pointer devices only). Mobile: full-bleed swipe carousel with
 * indicators and a counter. Both open the lightbox.
 * Re-mount with a new `key` when the colourway changes to reset position.
 */
export function ProductGallery({
  images,
  productName,
}: {
  images: GalleryImage[];
  productName: string;
}) {
  const [index, setIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState<{ index: number; origin: string } | null>(null);
  const track = useRef<HTMLUListElement>(null);
  const current = images[index] ?? images[0];

  const openAt = (next: number) => {
    setIndex(next);
    setLightboxOpen(true);
  };

  const scrollTo = (next: number) => {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
  };

  if (!current) {
    return <div className="aspect-[4/5] bg-muted" aria-hidden="true" />;
  }

  return (
    <m.div
      initial={{ opacity: 0.4 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
      aria-roledescription="carousel"
      aria-label={`${productName} images`}
    >
      {/* Mobile carousel */}
      <div className="relative lg:hidden">
        {images.length > 1 ? (
          <p
            aria-hidden="true"
            className="eyebrow pointer-events-none absolute top-3 right-0 z-10 bg-background/85 px-2 py-1 tabular-nums backdrop-blur-sm"
          >
            {index + 1} / {images.length}
          </p>
        ) : null}
        <ul
          ref={track}
          className="-mx-4 flex snap-x snap-mandatory [scrollbar-width:none] overflow-x-auto overscroll-x-contain sm:-mx-6"
          onScroll={(event) => {
            const el = event.currentTarget;
            const next = Math.round(el.scrollLeft / el.clientWidth);
            if (next !== index) setIndex(next);
          }}
        >
          {images.map((image, imageIndex) => (
            <li
              key={image.id}
              className="w-full shrink-0 snap-center"
              aria-roledescription="slide"
              aria-label={`${imageIndex + 1} of ${images.length}`}
            >
              <button
                type="button"
                onClick={() => openAt(imageIndex)}
                className="relative block aspect-[4/5] w-full overflow-hidden bg-muted"
                aria-label={`View ${TYPE_LABEL[image.type].toLowerCase()} image full screen`}
              >
                <MediaImage
                  src={image.url}
                  alt={image.alt}
                  fill
                  priority={imageIndex === 0}
                  sizes="100vw"
                  className="object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
        {images.length > 1 ? (
          <ol className="mt-3 flex justify-center gap-1.5" aria-label="Choose image">
            {images.map((image, imageIndex) => (
              <li key={image.id}>
                <button
                  type="button"
                  onClick={() => scrollTo(imageIndex)}
                  className="grid h-6 min-w-6 place-items-center"
                  aria-label={`Show image ${imageIndex + 1}: ${TYPE_LABEL[image.type]}`}
                  aria-current={imageIndex === index ? "true" : undefined}
                >
                  <span
                    className={cn(
                      "block h-1 w-6 transition-[transform,background-color] duration-300 ease-out-expo",
                      imageIndex === index ? "bg-foreground" : "scale-x-25 bg-foreground/30",
                    )}
                  />
                </button>
              </li>
            ))}
          </ol>
        ) : null}
      </div>

      {/* Desktop: every shot in an editorial stack beside the sticky buy
          column. The first runs full width; the rest pair up, and a lone last
          one runs full width too. */}
      <ul className="hidden gap-2 lg:grid lg:grid-cols-2" aria-label="Product images">
        {images.map((image, imageIndex) => {
          const wide =
            imageIndex === 0 || (imageIndex === images.length - 1 && imageIndex % 2 === 1);
          const zoomOrigin = zoom?.index === imageIndex ? zoom.origin : null;
          return (
            <li key={image.id} className={cn(wide && "col-span-2")}>
              <button
                type="button"
                onClick={() => openAt(imageIndex)}
                onPointerMove={(event) => {
                  if (event.pointerType !== "mouse") return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  setZoom({
                    index: imageIndex,
                    origin: `${(((event.clientX - rect.left) / rect.width) * 100).toFixed(1)}% ${(((event.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`,
                  });
                }}
                onPointerLeave={() => setZoom(null)}
                className="group/main relative block aspect-[4/5] w-full cursor-zoom-in overflow-hidden bg-muted"
                aria-label={`View ${TYPE_LABEL[image.type].toLowerCase()} image full screen`}
              >
                <MediaImage
                  src={image.url}
                  alt={image.alt}
                  fill
                  priority={imageIndex === 0}
                  sizes={wide ? "(min-width: 1440px) 50vw, 55vw" : "(min-width: 1440px) 25vw, 28vw"}
                  quality={85}
                  className="object-cover transition-transform duration-500 ease-out-expo motion-safe:group-hover/main:scale-[1.6]"
                  style={zoomOrigin ? { transformOrigin: zoomOrigin } : undefined}
                />
                <span className="eyebrow pointer-events-none absolute bottom-4 left-4 bg-background/85 px-2 py-1 backdrop-blur-sm">
                  {TYPE_LABEL[image.type]}
                </span>
                <span className="pointer-events-none absolute right-4 bottom-4 grid size-10 place-items-center bg-background/85 opacity-0 backdrop-blur-sm transition-opacity duration-300 group-hover/main:opacity-100 group-focus-visible/main:opacity-100">
                  <Expand aria-hidden="true" className="size-4" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <ProductLightbox
        images={images}
        index={index}
        onIndexChange={(next) => {
          setIndex(next);
          scrollTo(next);
        }}
        open={lightboxOpen}
        onOpenChange={setLightboxOpen}
        productName={productName}
      />
    </m.div>
  );
}
