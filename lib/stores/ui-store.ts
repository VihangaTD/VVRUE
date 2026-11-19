"use client";

import { create } from "zustand";

/**
 * Client UI state shared across islands (header buttons, drawers, overlays).
 * Server data never lives here.
 */
type UIState = {
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  openCart: () => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
};

export const useUIStore = create<UIState>()((set) => ({
  cartOpen: false,
  setCartOpen: (open) => set({ cartOpen: open }),
  openCart: () => set({ cartOpen: true }),
  searchOpen: false,
  setSearchOpen: (open) => set({ searchOpen: open }),
}));
