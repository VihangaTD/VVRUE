"use client";

import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

const MAX_ITEMS = 12;

type RecentlyViewedState = {
  /** Product ids, most recent first. */
  ids: string[];
  record: (id: string) => void;
};

/** Device-local history of viewed products (localStorage), loaded after mount. */
export const useRecentlyViewed = create<RecentlyViewedState>()(
  persist(
    (set, get) => ({
      ids: [],
      record: (id) =>
        set({ ids: [id, ...get().ids.filter((item) => item !== id)].slice(0, MAX_ITEMS) }),
    }),
    {
      // Storage key kept from before the VVRUE rebrand, so saved history survives.
      name: "vv-recently-viewed",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ ids: state.ids }),
      skipHydration: true,
    },
  ),
);

export function useRecentlyViewedHydrated() {
  return useSyncExternalStore(
    (onChange) => useRecentlyViewed.persist.onFinishHydration(onChange),
    () => useRecentlyViewed.persist.hasHydrated(),
    () => false,
  );
}
