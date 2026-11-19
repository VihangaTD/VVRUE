"use client";

import { Heart, Loader2, ShoppingBag, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState, useTransition } from "react";

import { ProductGridSkeleton } from "@/components/catalog/product-grid-skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ProductCard } from "@/components/store/product-card";
import { Button } from "@/components/ui/button";
import { getWishlistItemsAction } from "@/lib/actions/catalog";
import { formatPrice } from "@/lib/format/currency";
import { pluralize } from "@/lib/format/text";
import type { WishlistItem } from "@/lib/services/catalog";
import { useCart } from "@/lib/stores/cart-store";
import { useWishlist, useWishlistHydrated } from "@/lib/stores/wishlist-store";

/** Size/colour picker and "Move to bag" for one saved product. */
function MoveToBag({ item }: { item: WishlistItem }) {
  const id = useId();
  const remove = useWishlist((state) => state.remove);
  const add = useCart((state) => state.add);
  const inStock = item.variants.filter((variant) => variant.available > 0);
  const multipleColors = new Set(item.variants.map((variant) => variant.color)).size > 1;
  const [variantId, setVariantId] = useState(inStock.length === 1 ? inStock[0]!.id : "");
  const [pending, setPending] = useState(false);

  if (inStock.length === 0) {
    return (
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">Sold out</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => remove(item.id)}>
          <X aria-hidden="true" data-icon="inline-start" /> Remove
          <span className="sr-only"> {item.name}</span>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <label htmlFor={`${id}-variant`} className="sr-only">
        Choose a size for {item.name}
      </label>
      <select
        id={`${id}-variant`}
        value={variantId}
        onChange={(event) => setVariantId(event.target.value)}
        className="h-10 w-full border border-input bg-background px-2 text-sm"
      >
        <option value="" disabled>
          Choose a size
        </option>
        {item.variants.map((variant) => (
          <option key={variant.id} value={variant.id} disabled={variant.available <= 0}>
            {multipleColors ? `${variant.color} / ` : ""}
            {variant.size}
            {variant.available <= 0
              ? " (sold out)"
              : ` · ${formatPrice(variant.price, item.currency)}`}
          </option>
        ))}
      </select>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          className="flex-1"
          disabled={!variantId || pending}
          onClick={async () => {
            setPending(true);
            const result = await add(variantId, 1);
            setPending(false);
            // Moved: it's in the bag now, so it leaves the wishlist.
            if (result.ok) remove(item.id);
          }}
        >
          {pending ? (
            <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          ) : (
            <ShoppingBag aria-hidden="true" data-icon="inline-start" />
          )}
          Move to bag
          <span className="sr-only"> {item.name}</span>
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => remove(item.id)}>
          <X aria-hidden="true" />
          <span className="sr-only">Remove {item.name} from wishlist</span>
        </Button>
      </div>
    </div>
  );
}

/**
 * Saved products for this device. Ids come from localStorage; product data
 * (prices, stock) is always fetched fresh from the server. Products that were
 * deleted or unpublished since are dropped from the list, with a notice.
 */
export function WishlistView() {
  const hydrated = useWishlistHydrated();
  const ids = useWishlist((state) => state.ids);
  const clear = useWishlist((state) => state.clear);
  const remove = useWishlist((state) => state.remove);
  const [items, setItems] = useState<WishlistItem[] | null>(null);
  const [removedCount, setRemovedCount] = useState(0);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const key = ids.join(",");

  useEffect(() => {
    if (!hydrated) return;
    startTransition(async () => {
      if (!key) {
        setItems([]);
        return;
      }
      try {
        const result = await getWishlistItemsAction(key.split(","));
        setFailed(false);
        setItems(result.items);
        if (result.missing.length) {
          for (const missingId of result.missing) remove(missingId);
          setRemovedCount((count) => count + result.missing.length);
        }
      } catch {
        setFailed(true);
        setItems((current) => current ?? []);
      }
    });
  }, [hydrated, key, remove]);

  if (!hydrated || items === null) return <ProductGridSkeleton count={4} />;

  // Keep the saved order and hide removed items immediately (before refetch).
  const visible = ids
    .map((id) => items.find((item) => item.id === id))
    .filter((item): item is WishlistItem => item !== undefined);

  const notices = (
    <>
      {removedCount ? (
        <p role="status" className="border border-border bg-card px-4 py-3 text-sm">
          {pluralize(removedCount, "saved piece")} {removedCount === 1 ? "is" : "are"} no longer
          available and {removedCount === 1 ? "was" : "were"} removed from your wishlist.
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          Your wishlist couldn&apos;t refresh. Check your connection and reload.
        </p>
      ) : null}
    </>
  );

  if (visible.length === 0 && !pending) {
    return (
      <div className="space-y-6">
        {notices}
        <EmptyState
          tone="editorial"
          title="Nothing saved yet"
          description="Tap the heart on any piece to keep it here. Your wishlist is saved on this device."
          icon={Heart}
          action={
            <Button asChild>
              <Link href="/shop">Shop all</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-8" aria-busy={pending || undefined}>
      {notices}
      <div className="flex items-center justify-between gap-4">
        <p className="eyebrow text-muted-foreground" aria-live="polite">
          {pluralize(visible.length, "saved piece")}
        </p>
        <Button variant="link" className="eyebrow" onClick={clear}>
          Clear wishlist
        </Button>
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4 lg:gap-x-5">
        {visible.map((item) => (
          <li key={item.id} className="space-y-3" data-wishlist-item={item.slug}>
            <ProductCard product={item} />
            <MoveToBag item={item} />
          </li>
        ))}
      </ul>
    </div>
  );
}
