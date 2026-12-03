"use client";

import { Heart } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useWishlist, useWishlistHydrated } from "@/lib/stores/wishlist-store";
import { cn } from "@/lib/utils";

/** Heart toggle on product cards and pages. 44px hit area; state exposed via aria-pressed. */
export function WishlistButton({
  productId,
  productName,
  className,
}: {
  productId: string;
  productName: string;
  className?: string;
}) {
  const hydrated = useWishlistHydrated();
  const saved = useWishlist((state) => hydrated && state.ids.includes(productId));
  const toggle = useWishlist((state) => state.toggle);
  // Bumped on each click; re-keys the icon so the pop replays.
  const [clicks, setClicks] = useState(0);

  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const nowSaved = toggle(productId);
        setClicks((count) => count + 1);
        toast(nowSaved ? "Saved to wishlist" : "Removed from wishlist", {
          description: productName,
        });
      }}
      className={cn(
        "grid size-11 place-items-center bg-background/85 text-foreground backdrop-blur-sm transition-[color,background-color,transform] duration-200 hover:bg-background active:scale-90",
        saved && "text-highlight",
        className,
      )}
    >
      <Heart
        key={clicks}
        aria-hidden="true"
        className={cn(
          "size-[1.1rem] transition-transform duration-200",
          saved && "scale-110 fill-current",
          saved && clicks > 0 && "motion-safe:animate-heart-pop",
        )}
      />
    </button>
  );
}
