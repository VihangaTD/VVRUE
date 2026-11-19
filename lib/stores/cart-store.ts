"use client";

import { toast } from "sonner";
import { create } from "zustand";

import {
  addToCartAction,
  applyDiscountAction,
  getCartAction,
  removeDiscountAction,
  removeCartLineAction,
  updateCartLineAction,
  type CartActionResult,
} from "@/lib/actions/cart";
import type { CartSnapshot } from "@/lib/cart/snapshot";
import { useUIStore } from "@/lib/stores/ui-store";

type CartState = {
  snapshot: CartSnapshot | null;
  /** Variant id currently being changed (drawer controls show a pending state). */
  pendingVariantId: string | null;
  refresh: () => Promise<void>;
  add: (variantId: string, quantity: number) => Promise<CartActionResult>;
  setQuantity: (variantId: string, quantity: number) => Promise<void>;
  remove: (variantId: string) => Promise<void>;
  discountPending: boolean;
  /** Applies a code; errors are returned for inline display rather than toasted. */
  applyDiscount: (code: string) => Promise<CartActionResult>;
  removeDiscount: () => Promise<void>;
  /** Replaces the mirror with a summary the server returned elsewhere (e.g. checkout). */
  setSnapshot: (snapshot: CartSnapshot) => void;
};

/**
 * Client mirror of the server cart. The server is the source of truth: every
 * mutation goes through a Server Action that returns a freshly priced snapshot.
 */
export const useCart = create<CartState>()((set, get) => {
  const apply = (result: CartActionResult) => {
    if (result.snapshot) set({ snapshot: result.snapshot });
    if (!result.ok) toast.error(result.error);
    else if (result.notice) toast(result.notice);
    return result;
  };

  return {
    snapshot: null,
    pendingVariantId: null,
    discountPending: false,
    refresh: async () => {
      set({ snapshot: await getCartAction() });
    },
    add: async (variantId, quantity) => {
      set({ pendingVariantId: variantId });
      try {
        const result = await addToCartAction({ variantId, quantity });
        if (result.snapshot) set({ snapshot: result.snapshot });
        if (result.ok) {
          if (result.notice) toast(result.notice);
          useUIStore.getState().openCart();
        }
        return result;
      } finally {
        set({ pendingVariantId: null });
      }
    },
    setQuantity: async (variantId, quantity) => {
      if (get().pendingVariantId) return;
      set({ pendingVariantId: variantId });
      try {
        apply(await updateCartLineAction({ variantId, quantity }));
      } finally {
        set({ pendingVariantId: null });
      }
    },
    applyDiscount: async (code) => {
      set({ discountPending: true });
      try {
        const result = await applyDiscountAction(code);
        if (result.snapshot) set({ snapshot: result.snapshot });
        return result;
      } finally {
        set({ discountPending: false });
      }
    },
    removeDiscount: async () => {
      set({ discountPending: true });
      try {
        apply(await removeDiscountAction());
      } finally {
        set({ discountPending: false });
      }
    },
    setSnapshot: (snapshot) => set({ snapshot }),
    remove: async (variantId) => {
      set({ pendingVariantId: variantId });
      try {
        apply(await removeCartLineAction(variantId));
      } finally {
        set({ pendingVariantId: null });
      }
    },
  };
});
