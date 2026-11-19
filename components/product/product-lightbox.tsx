"use client";

import { AnimatePresence, m } from "motion/react";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { Dialog } from "radix-ui";
import { useRef, useState } from "react";

import { EASE_OUT_EXPO } from "@/components/animations/easing";
import type { GalleryImage } from "@/components/product/product-gallery";
import { MediaImage } from "@/components/shared/media-image";
import { Button } from "@/components/ui/button";

/**
 * Full-screen image viewer. Arrow keys / swipe move between images; tap or
 * the zoom button toggles a 2× view that pans with native scrolling.
 */
export function ProductLightbox({
  images,
  index,
  onIndexChange,
  open,
  onOpenChange,
  productName,
}: {
  images: GalleryImage[];
  index: number;
  onIndexChange: (index: number) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productName: string;
}) {
  const [zoomed, setZoomed] = useState(false);
  const touchStart = useRef<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const image = images[index];
  const count = images.length;

  const go = (delta: number) => {
    setZoomed(false);
    onIndexChange((index + delta + count) % count);
  };

  const toggleZoom = (event?: React.MouseEvent) => {
    const next = !zoomed;
    setZoomed(next);
    if (next && event && scroller.current) {
      // Centre the zoomed view on the point that was clicked.
      const rect = event.currentTarget.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      requestAnimationFrame(() => {
        const el = scroller.current;
        if (!el) return;
        el.scrollLeft = x * el.scrollWidth - el.clientWidth / 2;
        el.scrollTop = y * el.scrollHeight - el.clientHeight / 2;
      });
    }
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) setZoomed(false);
        onOpenChange(next);
      }}
    >
      <AnimatePresence>
        {open && image ? (
          <Dialog.Portal forceMount>
            <Dialog.Content
              asChild
              forceMount
              aria-describedby={undefined}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight") go(1);
                if (event.key === "ArrowLeft") go(-1);
              }}
            >
              <m.div
                className="dark fixed inset-0 z-[60] flex flex-col bg-background text-foreground outline-none"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22 }}
              >
                <Dialog.Title className="sr-only">
                  {productName}: image {index + 1} of {count}
                </Dialog.Title>
                <header className="flex h-14 shrink-0 items-center justify-between px-4 pt-[env(safe-area-inset-top)]">
                  <p className="eyebrow text-muted-foreground" aria-live="polite">
                    {index + 1} / {count}
                  </p>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11"
                      onClick={() => toggleZoom()}
                      aria-label={zoomed ? "Zoom out" : "Zoom in"}
                      aria-pressed={zoomed}
                    >
                      {zoomed ? (
                        <ZoomOut aria-hidden="true" className="size-5" />
                      ) : (
                        <ZoomIn aria-hidden="true" className="size-5" />
                      )}
                    </Button>
                    <Dialog.Close asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-11"
                        aria-label="Close image viewer"
                      >
                        <X aria-hidden="true" className="size-5" />
                      </Button>
                    </Dialog.Close>
                  </div>
                </header>

                <div
                  ref={scroller}
                  className={
                    zoomed ? "relative flex-1 overflow-auto" : "relative flex-1 overflow-hidden"
                  }
                  onTouchStart={(event) => {
                    touchStart.current = zoomed ? null : (event.touches[0]?.clientX ?? null);
                  }}
                  onTouchEnd={(event) => {
                    const start = touchStart.current;
                    const end = event.changedTouches[0]?.clientX;
                    touchStart.current = null;
                    if (start === null || end === undefined) return;
                    if (Math.abs(end - start) > 50) go(end < start ? 1 : -1);
                  }}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <m.button
                      key={image.id}
                      type="button"
                      onClick={toggleZoom}
                      aria-label={zoomed ? "Zoom out" : "Zoom in on image"}
                      className={
                        zoomed
                          ? "relative block h-[200%] w-[200%] cursor-zoom-out"
                          : "relative block size-full cursor-zoom-in"
                      }
                      initial={{ opacity: 0, scale: 0.98 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
                    >
                      <MediaImage
                        src={image.url}
                        alt={image.alt}
                        fill
                        sizes={zoomed ? "200vw" : "100vw"}
                        quality={90}
                        className="object-contain"
                      />
                    </m.button>
                  </AnimatePresence>
                </div>

                {count > 1 ? (
                  <footer className="flex shrink-0 items-center justify-between gap-4 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-12"
                      onClick={() => go(-1)}
                      aria-label="Previous image"
                    >
                      <ChevronLeft aria-hidden="true" className="size-5" />
                    </Button>
                    <ol className="flex gap-2" aria-label="Images">
                      {images.map((item, itemIndex) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setZoomed(false);
                              onIndexChange(itemIndex);
                            }}
                            className="grid size-6 place-items-center"
                            aria-label={`Image ${itemIndex + 1}`}
                            aria-current={itemIndex === index ? "true" : undefined}
                          >
                            <span
                              className={
                                itemIndex === index
                                  ? "block h-1.5 w-5 bg-foreground transition-all"
                                  : "block size-1.5 bg-foreground/40 transition-all"
                              }
                            />
                          </button>
                        </li>
                      ))}
                    </ol>
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-12"
                      onClick={() => go(1)}
                      aria-label="Next image"
                    >
                      <ChevronRight aria-hidden="true" className="size-5" />
                    </Button>
                  </footer>
                ) : null}
              </m.div>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
