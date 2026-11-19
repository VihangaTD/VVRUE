"use client";

import { AnimatePresence, m } from "motion/react";
import { Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";

import { EASE_OUT_EXPO } from "@/components/animations/easing";
import { PDP_END_ID } from "@/components/product/constants";
import { ProductGallery, type GalleryImage } from "@/components/product/product-gallery";
import { SizeGuideDrawer, type SizeGuideData } from "@/components/product/size-guide";
import { ColorPicker, QuantityStepper, SizePicker } from "@/components/product/variant-picker";
import { Price } from "@/components/shared/price";
import { Button } from "@/components/ui/button";
import { WishlistButton } from "@/components/wishlist/wishlist-button";
import { resolveVariantAction } from "@/lib/actions/product";
import { slugifyValue } from "@/lib/catalog/query";
import {
  clampQuantity,
  colorOptions,
  parseSelection,
  resolveVariant,
  sizeOptions,
  type ClientVariant,
  type Selection,
  type SizeOption,
} from "@/lib/catalog/variants";
import type { LiveVariant } from "@/lib/services/catalog";
import { useCart } from "@/lib/stores/cart-store";
import { cn } from "@/lib/utils";

export type ProductViewProps = {
  productId: string;
  productName: string;
  currency: string;
  variants: ClientVariant[];
  images: GalleryImage[];
  maxQuantityPerLine: number;
  sizeGuide: SizeGuideData | null;
  /** Server-rendered name, badges and rating. */
  header: React.ReactNode;
  /** Server-rendered short description. */
  intro: React.ReactNode;
  /** Server-rendered accordions shown under the add-to-bag area. */
  children: React.ReactNode;
  /** Admin preview: everything renders, but nothing can be added to the bag. */
  preview?: boolean;
};

/**
 * Product page gallery + buy box. The selection lives in the URL
 * (?color=&size=) so it survives reloads and can be shared. The static shell
 * renders the default selection; the URL-aware version takes over on the client.
 */
export function ProductView(props: ProductViewProps) {
  return (
    <Suspense fallback={<ProductViewInner {...props} search="" />}>
      <ProductViewFromUrl {...props} />
    </Suspense>
  );
}

function ProductViewFromUrl(props: ProductViewProps) {
  const searchParams = useSearchParams();
  return <ProductViewInner {...props} search={searchParams.toString()} />;
}

/** undefined = checking, null = couldn't verify (fall back to page data). */
type LiveState = Record<string, LiveVariant | null>;

function applyLive(options: SizeOption[], live: LiveState): SizeOption[] {
  return options.map((option) => {
    const state = option.variant ? live[option.variant.id] : undefined;
    if (!option.variant || !state) return option;
    if (state.status === "unavailable") return { ...option, inStock: false };
    return {
      ...option,
      inStock: state.status === "available",
      variant: { ...option.variant, available: state.available, isLowStock: state.isLowStock },
    };
  });
}

function ProductViewInner({
  productId,
  productName,
  currency,
  variants,
  images,
  maxQuantityPerLine,
  sizeGuide,
  header,
  intro,
  children,
  search,
  preview = false,
}: ProductViewProps & { search: string }) {
  // Local state updates the pickers instantly; the URL is written alongside it.
  // If the URL changes from elsewhere (e.g. a link to another colourway), re-read it.
  const [selection, setSelection] = useState(() =>
    parseSelection(new URLSearchParams(search), variants),
  );
  const [syncedSearch, setSyncedSearch] = useState(search);
  if (search !== syncedSearch) {
    setSyncedSearch(search);
    setSelection(parseSelection(new URLSearchParams(search), variants));
  }
  const selected = resolveVariant(variants, selection.colorSlug, selection.size);

  const [live, setLive] = useState<LiveState>({});
  const [refreshKey, setRefreshKey] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const sizeGroup = useRef<HTMLFieldSetElement>(null);
  const cta = useRef<HTMLDivElement>(null);
  const [barVisible, setBarVisible] = useState(false);

  const add = useCart((state) => state.add);
  const adding = useCart((state) => selected !== null && state.pendingVariantId === selected.id);

  // Resolve the selected combination against the database: SKU, price, stock.
  useEffect(() => {
    // Previews show the saved data; drafts aren't sellable, so skip the live check.
    if (!selected || preview) return;
    let cancelled = false;
    resolveVariantAction({ productId, color: selected.color, size: selected.size })
      .then((result) => {
        if (!cancelled) setLive((prev) => ({ ...prev, [selected.id]: result }));
      })
      .catch(() => {
        if (!cancelled) setLive((prev) => ({ ...prev, [selected.id]: null }));
      });
    return () => {
      cancelled = true;
    };
  }, [productId, selected, refreshKey, preview]);

  // Mobile add bar: shown once the main button has scrolled above the
  // viewport, hidden again when the end of the page content is reached.
  // (A scroll check rather than IntersectionObserver: jumping straight from
  // below the button to above it never changes its intersection state.)
  useEffect(() => {
    const target = cta.current;
    if (!target) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const end = document.getElementById(PDP_END_ID);
      const ctaAbove = target.getBoundingClientRect().bottom < 0;
      const endVisible = end ? end.getBoundingClientRect().top < window.innerHeight : false;
      setBarVisible(ctaAbove && !endVisible);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  const colors = colorOptions(variants);
  const color = colors.find((option) => option.slug === selection.colorSlug);
  const sizes = applyLive(sizeOptions(variants, selection.colorSlug), live);
  const colorVariants = variants.filter((variant) => variant.colorSlug === selection.colorSlug);

  const liveState = selected ? live[selected.id] : undefined;
  const checking = selected !== null && liveState === undefined;
  const resolved = liveState && liveState.status !== "unavailable" ? liveState : null;
  const unavailable = liveState?.status === "unavailable";

  const colorMin = Math.min(...colorVariants.map((variant) => variant.price));
  const price = resolved?.price ?? selected?.price ?? colorMin;
  const compareAtPrice = resolved
    ? resolved.compareAtPrice
    : (selected?.compareAtPrice ??
      colorVariants.find((variant) => variant.price === colorMin)?.compareAtPrice ??
      null);
  const showFrom = !selected && new Set(colorVariants.map((variant) => variant.price)).size > 1;
  const available = unavailable ? 0 : (resolved?.available ?? selected?.available ?? 0);
  const isLowStock = resolved?.isLowStock ?? selected?.isLowStock ?? false;
  const sku = resolved?.sku ?? selected?.sku ?? null;
  const soldOut = selected !== null && !checking && available === 0;
  const maxQuantity = Math.max(1, Math.min(available, maxQuantityPerLine));
  const qty = clampQuantity(quantity, available, maxQuantityPerLine);

  const galleryImages = useMemo(() => {
    const matching = images.filter(
      (image) => !image.color || slugifyValue(image.color) === selection.colorSlug,
    );
    return matching.length > 0 ? matching : images;
  }, [images, selection.colorSlug]);

  const updateSelection = (next: Selection) => {
    setSelection(next);
    const nextParams = new URLSearchParams(window.location.search);
    nextParams.set("color", next.colorSlug);
    if (next.size) nextParams.set("size", next.size);
    else nextParams.delete("size");
    setSyncedSearch(nextParams.toString());
    // Next.js syncs history.replaceState with useSearchParams; no server round trip.
    window.history.replaceState(null, "", `?${nextParams.toString()}${window.location.hash}`);
    setAddError(null);
  };

  const selectColor = (colorSlug: string) => {
    const keepSize = selection.size
      ? variants.some(
          (v) => v.colorSlug === colorSlug && v.size === selection.size && v.available > 0,
        )
      : false;
    updateSelection({ colorSlug, size: keepSize ? selection.size : null });
  };

  const selectSize = (size: string) => {
    setSizeError(null);
    updateSelection({ colorSlug: selection.colorSlug, size });
  };

  const promptForSize = () => {
    setSizeError("Select a size to continue.");
    const group = sizeGroup.current;
    if (!group) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    group.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    group.focus({ preventScroll: true });
  };

  const addToBag = async () => {
    if (!selected) {
      promptForSize();
      return;
    }
    if (soldOut || unavailable) return;
    setAddError(null);
    const result = await add(selected.id, qty);
    if (!result.ok) {
      setAddError(result.error);
      // Stock may have changed since the page rendered; re-check this option.
      setRefreshKey((key) => key + 1);
    }
  };

  const status = (() => {
    if (!selected) {
      if (color && !color.inStock)
        return { tone: "muted", text: `Sold out in ${color.name}.` } as const;
      return null;
    }
    if (checking) return { tone: "muted", text: "Checking stock…" } as const;
    if (unavailable) return { tone: "error", text: "This option is no longer available." } as const;
    if (soldOut) return { tone: "error", text: `Sold out in ${selected.size}.` } as const;
    if (isLowStock)
      return { tone: "warn", text: `Only ${available} left in ${selected.size}.` } as const;
    return { tone: "ok", text: "In stock." } as const;
  })();

  const buttonLabel = preview
    ? "Preview only"
    : !selected
      ? "Select a size"
      : unavailable
        ? "Unavailable"
        : soldOut
          ? "Sold out"
          : "Add to bag";
  const buttonDisabled =
    preview || adding || (selected !== null && (soldOut || unavailable || checking));

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-14">
      <ProductGallery key={selection.colorSlug} images={galleryImages} productName={productName} />

      <div className="lg:sticky lg:top-28 lg:self-start">
        <div className="space-y-4 border-b border-border pb-6">
          {header}
          <div className="flex min-h-7 items-center gap-2" aria-live="polite">
            {showFrom ? <span className="eyebrow text-muted-foreground">From</span> : null}
            <AnimatePresence mode="wait" initial={false}>
              <m.span
                key={`${price}-${compareAtPrice ?? ""}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
              >
                <Price
                  amount={price}
                  compareAtAmount={compareAtPrice}
                  currency={currency}
                  className="text-lg"
                />
              </m.span>
            </AnimatePresence>
          </div>
          {intro}
        </div>

        <div className="space-y-6 py-6">
          <ColorPicker
            name="color"
            options={colors}
            value={selection.colorSlug}
            onChange={selectColor}
          />

          <div className="space-y-1">
            <SizePicker
              name="size"
              options={sizes}
              value={selection.size}
              onChange={selectSize}
              error={sizeError}
              describedBy="stock-status"
              groupRef={sizeGroup}
            />
            <div className="flex items-center justify-between gap-4">
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-highlight" /> Low stock
              </p>
              {sizeGuide ? (
                <SizeGuideDrawer guide={sizeGuide} selectedSize={selection.size} />
              ) : null}
            </div>
          </div>

          <div
            className="flex min-h-10 flex-col justify-center gap-0.5"
            id="stock-status"
            aria-live="polite"
          >
            <AnimatePresence mode="wait" initial={false}>
              {status ? (
                <m.p
                  key={status.text}
                  className={cn(
                    "flex items-center gap-2 text-sm",
                    status.tone === "error" && "text-destructive",
                    status.tone === "warn" && "text-highlight",
                    status.tone === "muted" && "text-muted-foreground",
                  )}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                >
                  {status.tone === "ok" ? (
                    <span aria-hidden="true" className="size-2 rounded-full bg-success" />
                  ) : null}
                  {status.tone === "warn" ? (
                    <span aria-hidden="true" className="size-2 rounded-full bg-highlight" />
                  ) : null}
                  {checking ? (
                    <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : null}
                  {status.text}
                </m.p>
              ) : null}
            </AnimatePresence>
            <p
              className="font-mono text-[0.8125rem] text-muted-foreground"
              data-testid="variant-sku"
            >
              {sku ? `SKU ${sku}` : " "}
            </p>
          </div>

          <div ref={cta} className="flex flex-wrap gap-2">
            <QuantityStepper
              value={qty}
              max={maxQuantity}
              onChange={(next) => setQuantity(clampQuantity(next, available, maxQuantityPerLine))}
              disabled={!selected || soldOut || unavailable}
            />
            <Button
              size="lg"
              className="h-12 min-w-0 flex-1 max-[359px]:order-last max-[359px]:basis-full"
              onClick={addToBag}
              disabled={buttonDisabled}
              aria-describedby={addError ? "add-error" : undefined}
            >
              {adding ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {adding ? "Adding…" : buttonLabel}
            </Button>
            <WishlistButton
              productId={productId}
              productName={productName}
              className="size-12 shrink-0 border border-input bg-transparent max-[359px]:ml-auto"
            />
          </div>
          {addError ? (
            <p id="add-error" role="alert" className="-mt-3 text-sm text-destructive">
              {addError}
            </p>
          ) : null}
        </div>

        {children}
      </div>

      {/* Mobile add bar. Slides in (transform only, so nothing reflows) once the main button is off screen. */}
      <div
        className={cn(
          "fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md transition-transform duration-300 ease-out-expo lg:hidden",
          barVisible ? "translate-y-0" : "pointer-events-none translate-y-full",
        )}
        aria-hidden={!barVisible}
        inert={!barVisible}
        data-testid="mobile-add-bar"
      >
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-medium">{productName}</p>
            <p className="truncate text-xs text-muted-foreground">
              {color?.name}
              {selected ? ` · ${selected.size}` : ""} ·{" "}
              <Price
                amount={price}
                compareAtAmount={null}
                currency={currency}
                className="text-xs"
              />
            </p>
          </div>
          <Button
            size="lg"
            className="h-12 shrink-0 px-6"
            onClick={addToBag}
            disabled={buttonDisabled}
          >
            {adding ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {adding ? "Adding…" : buttonLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
