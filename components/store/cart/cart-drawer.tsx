"use client";

import { AnimatePresence, m } from "motion/react";
import { ArrowRight, Loader2, Minus, Plus, ShoppingBag, X } from "lucide-react";
import Link from "next/link";
import { Dialog } from "radix-ui";

import { DRAWER_TRANSITION, EASE_OUT_EXPO, SCRIM_TRANSITION } from "@/components/animations/easing";
import { MediaImage } from "@/components/shared/media-image";
import { Price } from "@/components/shared/price";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/lib/format/currency";
import { pluralize } from "@/lib/format/text";
import { cn } from "@/lib/utils";

export type CartDrawerLine = {
  id: string;
  name: string;
  href: string;
  variantTitle: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  lineTotal: number;
  codeDiscount: number;
  /** Highest quantity allowed right now (omit for read-only lines). */
  maxQuantity?: number;
  issue?: "UNAVAILABLE" | "INSUFFICIENT_STOCK" | "CURRENCY_MISMATCH" | null;
};

type CartDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lines: CartDrawerLine[];
  /** Server-computed subtotal in minor units. */
  subtotal: number;
  currency: string;
  freeShippingThreshold?: number | null;
  /** Interactive mode: provide handlers to allow quantity changes and removal. */
  onQuantityChange?: (lineId: string, quantity: number) => void;
  onRemove?: (lineId: string) => void;
  pendingLineId?: string | null;
  /** False when a line needs attention (e.g. sold out) before checkout. */
  isPurchasable?: boolean;
  /** Server-computed order discount (minor units). */
  discountTotal?: number;
  discountCode?: string | null;
  /** Server-computed amount left for free shipping; overrides the threshold maths. */
  freeShippingRemaining?: number | null;
  /** Where Checkout goes. Omit for sample bags (the button stays disabled). */
  checkoutHref?: string;
};

const ISSUE_COPY: Record<NonNullable<CartDrawerLine["issue"]>, string> = {
  UNAVAILABLE: "No longer available. Remove it to continue.",
  INSUFFICIENT_STOCK: "Not enough stock for this quantity.",
  CURRENCY_MISMATCH: "Can't be bought in this currency.",
};

/**
 * Slide-in bag. Renders server-priced lines; never computes prices itself.
 * Quantity changes and removals call back to the server, which returns a
 * freshly priced cart.
 */
export function CartDrawer({
  open,
  onOpenChange,
  lines,
  subtotal,
  currency,
  freeShippingThreshold,
  onQuantityChange,
  onRemove,
  pendingLineId,
  isPurchasable = true,
  discountTotal = 0,
  discountCode,
  freeShippingRemaining,
  checkoutHref,
}: CartDrawerProps) {
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const remaining =
    freeShippingRemaining !== undefined
      ? freeShippingRemaining
      : freeShippingThreshold != null
        ? Math.max(0, freeShippingThreshold - subtotal)
        : null;
  const progress =
    freeShippingThreshold && remaining !== null
      ? Math.min(
          100,
          Math.round(((freeShippingThreshold - remaining) / freeShippingThreshold) * 100),
        )
      : 0;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open ? (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <m.div
                className="fixed inset-0 z-50 bg-ink/45"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={SCRIM_TRANSITION}
              />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount aria-describedby={undefined}>
              <m.aside
                className="fixed inset-y-0 right-0 z-50 flex w-[min(100%,28rem)] flex-col bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] shadow-2xl outline-none"
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={DRAWER_TRANSITION}
              >
                <header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-5">
                  {/* Inline (not flex) so the space survives: the name stays "Bag (2)". */}
                  <Dialog.Title className="display text-3xl">
                    Bag
                    {itemCount > 0 ? (
                      <>
                        {" "}
                        <span className="align-super font-mono text-[0.8125rem] tracking-normal">
                          ({itemCount})
                        </span>
                      </>
                    ) : null}
                  </Dialog.Title>
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="icon" className="size-11" aria-label="Close bag">
                      <X aria-hidden="true" className="size-5" />
                    </Button>
                  </Dialog.Close>
                </header>

                {lines.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-5 px-8 text-center">
                    <ShoppingBag
                      aria-hidden="true"
                      className="size-9 text-muted-foreground"
                      strokeWidth={1.25}
                    />
                    <div className="space-y-2">
                      <p className="display text-4xl">Your bag is empty</p>
                      <p className="text-sm text-muted-foreground">
                        Heavyweight pieces are waiting for you.
                      </p>
                    </div>
                    <Dialog.Close asChild>
                      <Button asChild>
                        <Link href="/new-arrivals">
                          Shop new arrivals
                          <ArrowRight data-icon="inline-end" aria-hidden="true" />
                        </Link>
                      </Button>
                    </Dialog.Close>
                  </div>
                ) : (
                  <>
                    {remaining !== null ? (
                      <div className="border-b border-border px-5 py-3">
                        <p className="text-xs" aria-live="polite">
                          {remaining === 0
                            ? "You've unlocked free standard shipping."
                            : `${formatPrice(remaining, currency)} away from free standard shipping.`}
                        </p>
                        <div className="mt-2 h-1 overflow-hidden bg-muted" aria-hidden="true">
                          <div
                            className="h-full origin-left bg-highlight transition-transform duration-700 ease-out-expo"
                            style={{ transform: `scaleX(${progress / 100})` }}
                          />
                        </div>
                      </div>
                    ) : null}
                    <ul
                      className="flex-1 divide-y divide-border overflow-y-auto overscroll-contain px-5"
                      aria-label="Items in your bag"
                    >
                      <AnimatePresence initial={false}>
                        {lines.map((line, index) => {
                          const pending = pendingLineId === line.id;
                          const interactive =
                            Boolean(onQuantityChange) && line.maxQuantity !== undefined;
                          return (
                            <m.li
                              key={line.id}
                              className={cn(
                                "flex gap-4 py-4 transition-opacity",
                                pending && "opacity-60",
                              )}
                              initial={{ opacity: 0, x: 16 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: 16 }}
                              transition={{
                                duration: 0.28,
                                delay: Math.min(index, 4) * 0.04,
                                ease: EASE_OUT_EXPO,
                              }}
                              aria-busy={pending || undefined}
                            >
                              <div className="relative aspect-[4/5] w-24 shrink-0 overflow-hidden bg-muted">
                                {line.imageUrl ? (
                                  <MediaImage
                                    src={line.imageUrl}
                                    alt=""
                                    fill
                                    sizes="96px"
                                    className={cn(
                                      "object-cover",
                                      line.issue === "UNAVAILABLE" && "grayscale",
                                    )}
                                  />
                                ) : null}
                              </div>
                              <div className="flex min-w-0 flex-1 flex-col gap-1">
                                <div className="flex items-start justify-between gap-2">
                                  <Dialog.Close asChild>
                                    <Link
                                      href={line.href}
                                      className="text-base font-medium hover:text-highlight"
                                    >
                                      {line.name}
                                    </Link>
                                  </Dialog.Close>
                                  {onRemove ? (
                                    <button
                                      type="button"
                                      onClick={() => onRemove(line.id)}
                                      disabled={pending}
                                      className="eyebrow -mr-1 shrink-0 p-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                                      aria-label={`Remove ${line.name}, ${line.variantTitle}`}
                                    >
                                      Remove
                                    </button>
                                  ) : null}
                                </div>
                                <p className="text-xs text-muted-foreground">{line.variantTitle}</p>
                                {line.issue ? (
                                  <p className="text-xs text-destructive" role="status">
                                    {ISSUE_COPY[line.issue]}
                                  </p>
                                ) : null}
                                <div className="mt-auto flex items-end justify-between gap-2 pt-1">
                                  {interactive && line.issue !== "UNAVAILABLE" ? (
                                    <div
                                      className="flex items-center border border-input"
                                      role="group"
                                      aria-label={`Quantity for ${line.name}`}
                                    >
                                      <button
                                        type="button"
                                        className="grid size-9 place-items-center disabled:opacity-40"
                                        onClick={() =>
                                          onQuantityChange?.(line.id, line.quantity - 1)
                                        }
                                        disabled={pending || line.quantity <= 1}
                                        aria-label="Decrease quantity"
                                      >
                                        <Minus aria-hidden="true" className="size-3.5" />
                                      </button>
                                      <span
                                        className="grid w-8 place-items-center font-mono text-xs"
                                        aria-live="polite"
                                      >
                                        {pending ? (
                                          <Loader2
                                            aria-label="Updating"
                                            className="size-3.5 animate-spin"
                                          />
                                        ) : (
                                          line.quantity
                                        )}
                                      </span>
                                      <button
                                        type="button"
                                        className="grid size-9 place-items-center disabled:opacity-40"
                                        onClick={() =>
                                          onQuantityChange?.(line.id, line.quantity + 1)
                                        }
                                        disabled={
                                          pending || line.quantity >= (line.maxQuantity ?? 0)
                                        }
                                        aria-label="Increase quantity"
                                      >
                                        <Plus aria-hidden="true" className="size-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <p className="text-xs text-muted-foreground">
                                      Qty {line.quantity}
                                    </p>
                                  )}
                                  <Price
                                    amount={line.lineTotal}
                                    compareAtAmount={
                                      line.compareAtPrice
                                        ? line.compareAtPrice * line.quantity
                                        : null
                                    }
                                    currency={currency}
                                    className="text-sm"
                                  />
                                  {line.codeDiscount > 0 ? (
                                    <p className="w-full text-right text-[0.8125rem] text-highlight">
                                      −{formatPrice(line.codeDiscount, currency)} with your code
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                            </m.li>
                          );
                        })}
                      </AnimatePresence>
                    </ul>
                    <footer className="space-y-3 border-t border-border px-5 py-5">
                      <div className="flex items-baseline justify-between">
                        <span className="eyebrow">Subtotal · {pluralize(itemCount, "item")}</span>
                        <span className="font-mono text-sm" aria-live="polite">
                          {formatPrice(subtotal, currency)}
                        </span>
                      </div>
                      {discountTotal > 0 ? (
                        <div className="flex items-baseline justify-between text-highlight">
                          <span className="eyebrow">
                            Discount{discountCode ? ` · ${discountCode}` : ""}
                          </span>
                          <span className="font-mono text-sm">
                            −{formatPrice(discountTotal, currency)}
                          </span>
                        </div>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        Shipping and taxes are calculated at checkout.
                      </p>
                      {checkoutHref && isPurchasable ? (
                        <Dialog.Close asChild>
                          <Button asChild size="lg" className="w-full">
                            <Link href={checkoutHref}>
                              Checkout
                              <ArrowRight data-icon="inline-end" aria-hidden="true" />
                            </Link>
                          </Button>
                        </Dialog.Close>
                      ) : (
                        <Button
                          size="lg"
                          className="w-full"
                          disabled
                          aria-describedby="checkout-note"
                        >
                          Checkout
                        </Button>
                      )}
                      {!isPurchasable ? (
                        <p id="checkout-note" className="text-center text-xs text-destructive">
                          Resolve the items marked above before checking out.
                        </p>
                      ) : !checkoutHref ? (
                        <p id="checkout-note" className="text-center text-xs text-muted-foreground">
                          This is a sample bag.
                        </p>
                      ) : null}
                      <Dialog.Close asChild>
                        <Link
                          href="/cart"
                          className="eyebrow block py-2 text-center underline-offset-4 hover:underline"
                        >
                          View bag
                        </Link>
                      </Dialog.Close>
                    </footer>
                  </>
                )}
              </m.aside>
            </Dialog.Content>
          </Dialog.Portal>
        ) : null}
      </AnimatePresence>
    </Dialog.Root>
  );
}
