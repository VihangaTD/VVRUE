"use client";

import { useEffect } from "react";

import { useRecentlyViewed } from "@/lib/stores/recently-viewed-store";
import { useWishlist } from "@/lib/stores/wishlist-store";

/** Loads device-local lists (wishlist, recently viewed) from localStorage after the first render. */
export function WishlistHydrator() {
  useEffect(() => {
    void useWishlist.persist.rehydrate();
    void useRecentlyViewed.persist.rehydrate();
  }, []);
  return null;
}
