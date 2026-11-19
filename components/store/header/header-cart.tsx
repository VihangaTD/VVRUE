"use client";

import { ShoppingBag } from "lucide-react";
import { useEffect } from "react";

import { CartDrawer } from "@/components/store/cart/cart-drawer";
import { Button } from "@/components/ui/button";
import { siteConfig } from "@/lib/site-config";
import { useCart } from "@/lib/stores/cart-store";
import { useUIStore } from "@/lib/stores/ui-store";

/** Bag button + drawer, backed by the server cart (cookie token, server pricing). */
export function HeaderCart() {
  const open = useUIStore((state) => state.cartOpen);
  const setOpen = useUIStore((state) => state.setCartOpen);
  const snapshot = useCart((state) => state.snapshot);
  const pending = useCart((state) => state.pendingVariantId);
  const refresh = useCart((state) => state.refresh);
  const setQuantity = useCart((state) => state.setQuantity);
  const remove = useCart((state) => state.remove);
  const itemCount = snapshot?.itemCount ?? 0;

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Re-sync when the drawer opens (another tab may have changed the bag).
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="relative size-11"
        aria-label={itemCount > 0 ? `Bag, ${itemCount} items` : "Bag"}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <ShoppingBag aria-hidden="true" className="size-5" />
        {itemCount > 0 ? (
          <span
            key={itemCount}
            className="absolute top-1.5 right-1.5 grid size-4 animate-in place-items-center rounded-full bg-highlight font-mono text-[0.6875rem] text-highlight-foreground duration-200 zoom-in-50"
          >
            {itemCount > 9 ? "9+" : itemCount}
          </span>
        ) : null}
      </Button>
      <CartDrawer
        open={open}
        onOpenChange={setOpen}
        lines={snapshot?.lines ?? []}
        subtotal={snapshot?.subtotal ?? 0}
        currency={snapshot?.currency ?? siteConfig.currency}
        freeShippingThreshold={snapshot?.freeShippingThreshold}
        isPurchasable={snapshot?.isPurchasable ?? true}
        discountTotal={snapshot?.discountTotal ?? 0}
        discountCode={snapshot?.discount?.status === "applied" ? snapshot.discount.code : null}
        freeShippingRemaining={snapshot?.freeShippingRemaining ?? null}
        checkoutHref="/checkout"
        pendingLineId={pending}
        onQuantityChange={(id, quantity) => void setQuantity(id, quantity)}
        onRemove={(id) => void remove(id)}
      />
    </>
  );
}
