"use client";

import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

const MAX_ITEMS = 100;

type WishlistState = {
  /** Product ids, newest first. */
  ids: string[];
  toggle: (id: string) => boolean;
  remove: (id: string) => void;
  clear: () => void;
};

/**
 * Device-local wishlist (localStorage). `skipHydration` keeps the first
 * client render identical to the server render; <WishlistHydrator /> loads
 * the saved list after mount. Account-synced wishlists can replace the
 * storage later without changing consumers.
 */
export const useWishlist = create<WishlistState>()(
  persist(
    (set, get) => ({
      ids: [],
      toggle: (id) => {
        const saved = get().ids.includes(id);
        set({
          ids: saved
            ? get().ids.filter((item) => item !== id)
            : [id, ...get().ids].slice(0, MAX_ITEMS),
        });
        return !saved;
      },
      remove: (id) => set({ ids: get().ids.filter((item) => item !== id) }),
      clear: () => set({ ids: [] }),
    }),
    {
      // Storage key kept from before the VVRUE rebrand, so saved wishlists survive.
      name: "vv-wishlist",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ ids: state.ids }),
      skipHydration: true,
    },
  ),
);

/** True once the persisted list has been loaded on the client (always false on the server). */
export function useWishlistHydrated() {
  return useSyncExternalStore(
    (onChange) => useWishlist.persist.onFinishHydration(onChange),
    () => useWishlist.persist.hasHydrated(),
    () => false,
  );
}
